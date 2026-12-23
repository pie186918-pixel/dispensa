-- Dispensa: tabelle e regole di sicurezza.
-- Incolla tutto in Supabase > SQL Editor > New query > Run. Va eseguito una sola volta, poi esegui cucine-condivise.sql.
-- I nomi iniziano con "dispensa_", quindi può stare anche in un progetto Supabase che usi già.

-- 1) Tabelle
create table if not exists public.dispensa_utenti (
  user_id uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  creato timestamptz not null default now()
);

create table if not exists public.dispensa_spazi (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  nome text not null check (char_length(btrim(nome)) between 1 and 40),
  tipo text not null,
  posizione int not null default 0,
  creato timestamptz not null default now(),
  unique (id, user_id)
);
-- I tipi di mobile (rimessi ogni volta, così il file aggiorna anche un database già creato)
alter table public.dispensa_spazi drop constraint if exists dispensa_spazi_tipo_check;
alter table public.dispensa_spazi add constraint dispensa_spazi_tipo_check
  check (tipo in ('mensola','ripiano','cassetti','colonna','frigo','freezer','cesto','cantinetta','scatola'));
create index if not exists dispensa_spazi_utente on public.dispensa_spazi(user_id, posizione);

create table if not exists public.dispensa_articoli (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  spazio_id uuid not null,
  nome text not null check (char_length(btrim(nome)) between 1 and 80),
  quantita numeric not null default 1 check (quantita > 0),
  unita text not null default 'pz' check (unita in ('pz','g','kg','ml','l')),
  messo_il date not null default current_date,
  scadenza date,
  creato timestamptz not null default now(),
  -- lo spazio deve essere dello stesso utente dell'articolo
  foreign key (spazio_id, user_id) references public.dispensa_spazi(id, user_id) on delete cascade
);
create index if not exists dispensa_articoli_utente on public.dispensa_articoli(user_id, scadenza);
create index if not exists dispensa_articoli_spazio on public.dispensa_articoli(spazio_id, user_id);

-- Tutto quello che hai già comprato: resta anche quando l'articolo finisce o scade (serve ai suggerimenti)
create table if not exists public.dispensa_storico (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  chiave text not null,
  nome text not null,
  volte int not null default 1,
  ultimo timestamptz not null default now(),
  primary key (user_id, chiave)
);

-- 2) Ogni nome salvato finisce nello storico
create or replace function public.dispensa_ricorda()
returns trigger language plpgsql set search_path = public as $$
begin
  insert into public.dispensa_storico (user_id, chiave, nome)
  values (new.user_id, lower(btrim(new.nome)), btrim(new.nome))
  on conflict (user_id, chiave) do update
    set volte = dispensa_storico.volte + 1, nome = excluded.nome, ultimo = now();
  return new;
end; $$;

drop trigger if exists dispensa_ricorda_ins on public.dispensa_articoli;
create trigger dispensa_ricorda_ins after insert on public.dispensa_articoli
  for each row execute function public.dispensa_ricorda();
drop trigger if exists dispensa_ricorda_upd on public.dispensa_articoli;
create trigger dispensa_ricorda_upd after update of nome on public.dispensa_articoli
  for each row when (old.nome is distinct from new.nome) execute function public.dispensa_ricorda();

-- 3) L'app chiama questa funzione quando si apre:
--    la prima volta crea Credenza, Frigo e Freezer; ogni volta elimina ciò che è scaduto da più di 10 giorni.
--    Restituisce quanti articoli ha eliminato.
create or replace function public.dispensa_apri()
returns int language plpgsql set search_path = public as $$
declare n int; oggi date := (now() at time zone 'Europe/Rome')::date;
begin
  if auth.uid() is null then raise exception 'Serve il login'; end if;
  insert into public.dispensa_utenti (user_id) values (auth.uid()) on conflict do nothing;
  if found then
    insert into public.dispensa_spazi (nome, tipo, posizione)
    values ('Credenza','mensola',0), ('Frigo','frigo',1), ('Freezer','freezer',2);
  end if;
  delete from public.dispensa_articoli where user_id = auth.uid() and scadenza < oggi - 10;
  get diagnostics n = row_count;
  return n;
end; $$;

-- 4) Sicurezza: ognuno vede e modifica solo le proprie cose
do $$
declare t text;
begin
  foreach t in array array['dispensa_utenti','dispensa_spazi','dispensa_articoli','dispensa_storico'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists "solo i miei" on public.%I', t);
    execute format('create policy "solo i miei" on public.%I for all to authenticated
      using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()))', t);
    execute format('revoke all on public.%I from anon', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
  end loop;
end $$;
revoke execute on function public.dispensa_apri() from public, anon;
grant execute on function public.dispensa_apri() to authenticated;

notify pgrst, 'reload schema';
