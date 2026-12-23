-- Dispensa: cucine condivise con codice d'invito.
-- Esegui una sola volta, DOPO schema.sql. I dati già salvati restano:
-- ogni utente si ritrova la sua cucina, con dentro le stanze e gli articoli che aveva.

begin;

-- 1) Cucine e persone. Gestisce la cucina chi c'è dentro da più tempo.
create table public.dispensa_cucine (
  id uuid primary key default gen_random_uuid(),
  nome text not null check (char_length(btrim(nome)) between 1 and 40),
  codice text not null unique,
  creato timestamptz not null default now()
);
create table public.dispensa_membri (
  cucina_id uuid not null references public.dispensa_cucine(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  email text not null default '',
  entrato timestamptz not null default clock_timestamp(),
  primary key (cucina_id, user_id)
);
create index dispensa_membri_utente on public.dispensa_membri(user_id);

-- 2) Funzioni interne: stanno in uno schema che l'app non può chiamare da fuori
create schema dispensa_interno;
grant usage on schema dispensa_interno to authenticated;

create table dispensa_interno.tentativi (
  user_id uuid not null references auth.users(id) on delete cascade,
  quando timestamptz not null default now()
);
create index tentativi_utente on dispensa_interno.tentativi(user_id, quando);
alter table dispensa_interno.tentativi enable row level security;

-- Sei lettere a caso, senza I e O che si confondono con 1 e 0
create function dispensa_interno.codice()
returns text language plpgsql volatile set search_path = '' as $$
declare b bytea; c text;
begin
  loop
    b := uuid_send(gen_random_uuid());
    select string_agg(substr('ABCDEFGHJKLMNPQRSTUVWXYZ', get_byte(b, i) % 24 + 1, 1), '') into c from generate_series(0, 5) i;
    exit when not exists (select 1 from public.dispensa_cucine where codice = c);
  end loop;
  return c;
end; $$;

create function dispensa_interno.dentro(p_cucina uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.dispensa_membri where cucina_id = p_cucina and user_id = auth.uid());
$$;

create function dispensa_interno.gestisce(p_cucina uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((select user_id = auth.uid() from public.dispensa_membri where cucina_id = p_cucina order by entrato, user_id limit 1), false);
$$;

-- Quando esce l'ultima persona la cucina si elimina
create function dispensa_interno.cucina_vuota()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  delete from public.dispensa_cucine c where c.id = old.cucina_id
    and not exists (select 1 from public.dispensa_membri m where m.cucina_id = c.id);
  return null;
end; $$;
create trigger dispensa_cucina_vuota after delete on public.dispensa_membri
  for each row execute function dispensa_interno.cucina_vuota();

-- 3) I dati passano dall'utente alla sua cucina
insert into public.dispensa_cucine (id, nome, codice)
  select user_id, 'La mia cucina', dispensa_interno.codice() from public.dispensa_utenti;
insert into public.dispensa_membri (cucina_id, user_id, email)
  select u.user_id, u.user_id, coalesce(a.email, '') from public.dispensa_utenti u join auth.users a on a.id = u.user_id;

drop trigger dispensa_ricorda_ins on public.dispensa_articoli;
drop trigger dispensa_ricorda_upd on public.dispensa_articoli;
drop function public.dispensa_apri();
drop policy "solo i miei" on public.dispensa_spazi;
drop policy "solo i miei" on public.dispensa_articoli;
drop policy "solo i miei" on public.dispensa_storico;
alter table public.dispensa_articoli drop constraint dispensa_articoli_spazio_id_user_id_fkey;

-- La cucina di partenza ha lo stesso id dell'utente: basta rinominare la colonna
alter table public.dispensa_spazi drop constraint dispensa_spazi_user_id_fkey;
alter table public.dispensa_articoli drop constraint dispensa_articoli_user_id_fkey;
alter table public.dispensa_storico drop constraint dispensa_storico_user_id_fkey;
alter table public.dispensa_spazi rename column user_id to cucina_id;
alter table public.dispensa_articoli rename column user_id to cucina_id;
alter table public.dispensa_storico rename column user_id to cucina_id;
alter table public.dispensa_spazi alter cucina_id drop default,
  add constraint dispensa_spazi_cucina_fkey foreign key (cucina_id) references public.dispensa_cucine(id) on delete cascade;
alter table public.dispensa_articoli alter cucina_id drop default,
  add constraint dispensa_articoli_cucina_fkey foreign key (cucina_id) references public.dispensa_cucine(id) on delete cascade,
  add constraint dispensa_articoli_spazio_fkey foreign key (spazio_id, cucina_id) references public.dispensa_spazi(id, cucina_id) on delete cascade;
alter table public.dispensa_storico alter cucina_id drop default,
  add constraint dispensa_storico_cucina_fkey foreign key (cucina_id) references public.dispensa_cucine(id) on delete cascade;
drop table public.dispensa_utenti;

create or replace function public.dispensa_ricorda()
returns trigger language plpgsql set search_path = public as $$
begin
  insert into public.dispensa_storico (cucina_id, chiave, nome)
  values (new.cucina_id, lower(btrim(new.nome)), btrim(new.nome))
  on conflict (cucina_id, chiave) do update
    set volte = dispensa_storico.volte + 1, nome = excluded.nome, ultimo = now();
  return new;
end; $$;
create trigger dispensa_ricorda_ins after insert on public.dispensa_articoli
  for each row execute function public.dispensa_ricorda();
create trigger dispensa_ricorda_upd after update of nome on public.dispensa_articoli
  for each row when (old.nome is distinct from new.nome) execute function public.dispensa_ricorda();

-- 4) Quello che l'app può chiedere
create function public.dispensa_crea(p_nome text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare c uuid;
begin
  if auth.uid() is null then raise exception 'Serve il login'; end if;
  if (select count(*) from public.dispensa_membri where user_id = auth.uid()) >= 10 then raise exception 'Sei già in 10 cucine'; end if;
  insert into public.dispensa_cucine (nome, codice) values (btrim(p_nome), dispensa_interno.codice()) returning id into c;
  insert into public.dispensa_membri (cucina_id, user_id, email)
    select c, id, coalesce(email, '') from auth.users where id = auth.uid();
  insert into public.dispensa_spazi (cucina_id, nome, tipo, posizione)
    values (c, 'Credenza', 'mensola', 0), (c, 'Frigo', 'frigo', 1), (c, 'Freezer', 'freezer', 2);
  return c;
end; $$;

-- Restituisce la cucina, oppure null se il codice è sbagliato. Massimo 10 errori all'ora.
create function public.dispensa_entra(p_codice text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare c uuid;
begin
  if auth.uid() is null then raise exception 'Serve il login'; end if;
  perform pg_advisory_xact_lock(hashtext(auth.uid()::text));
  delete from dispensa_interno.tentativi where user_id = auth.uid() and quando < now() - interval '1 hour';
  if (select count(*) from dispensa_interno.tentativi where user_id = auth.uid()) >= 10 then raise exception 'Troppi codici sbagliati'; end if;
  select id into c from public.dispensa_cucine where codice = upper(regexp_replace(p_codice, '[^A-Za-z]', '', 'g'));
  if c is null then
    insert into dispensa_interno.tentativi (user_id) values (auth.uid());
    return null;
  end if;
  insert into public.dispensa_membri (cucina_id, user_id, email)
    select c, id, coalesce(email, '') from auth.users where id = auth.uid()
    on conflict do nothing;
  return c;
end; $$;

create function public.dispensa_nuovo_codice(p_cucina uuid)
returns text language plpgsql security definer set search_path = '' as $$
declare n text;
begin
  if not dispensa_interno.gestisce(p_cucina) then raise exception 'Può farlo solo chi gestisce la cucina'; end if;
  update public.dispensa_cucine set codice = dispensa_interno.codice() where id = p_cucina returning codice into n;
  return n;
end; $$;

-- Esci tu, oppure (se gestisci la cucina) togli un'altra persona. Togliendo qualcuno cambia anche il codice.
create function public.dispensa_esci(p_cucina uuid, p_utente uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if p_utente is distinct from auth.uid() then
    if not dispensa_interno.gestisce(p_cucina) then raise exception 'Può farlo solo chi gestisce la cucina'; end if;
    update public.dispensa_cucine set codice = dispensa_interno.codice() where id = p_cucina;
  end if;
  delete from public.dispensa_membri where cucina_id = p_cucina and user_id = p_utente;
end; $$;

-- Toglie ciò che è scaduto da più di 10 giorni e dice quanti articoli ha tolto
create function public.dispensa_apri(p_cucina uuid)
returns int language plpgsql set search_path = public as $$
declare n int; oggi date := (now() at time zone 'Europe/Rome')::date;
begin
  delete from public.dispensa_articoli where cucina_id = p_cucina and scadenza < oggi - 10;
  get diagnostics n = row_count;
  return n;
end; $$;

-- 5) Sicurezza: ognuno vede solo le cucine in cui è entrato
alter table public.dispensa_cucine enable row level security;
alter table public.dispensa_membri enable row level security;
create policy "le mie cucine" on public.dispensa_cucine for select to authenticated using (dispensa_interno.dentro(id));
create policy "rinomino le mie cucine" on public.dispensa_cucine for update to authenticated using (dispensa_interno.dentro(id)) with check (dispensa_interno.dentro(id));
create policy "chi c'è nelle mie cucine" on public.dispensa_membri for select to authenticated using (dispensa_interno.dentro(cucina_id));
create policy "solo le mie cucine" on public.dispensa_spazi for all to authenticated using (dispensa_interno.dentro(cucina_id)) with check (dispensa_interno.dentro(cucina_id));
create policy "solo le mie cucine" on public.dispensa_articoli for all to authenticated using (dispensa_interno.dentro(cucina_id)) with check (dispensa_interno.dentro(cucina_id));
create policy "solo le mie cucine" on public.dispensa_storico for all to authenticated using (dispensa_interno.dentro(cucina_id)) with check (dispensa_interno.dentro(cucina_id));

revoke all on public.dispensa_cucine, public.dispensa_membri from anon, authenticated;
grant select on public.dispensa_cucine, public.dispensa_membri to authenticated;
grant update (nome) on public.dispensa_cucine to authenticated;

revoke execute on all functions in schema dispensa_interno from public;
grant execute on function dispensa_interno.dentro(uuid) to authenticated;
revoke execute on function public.dispensa_crea(text), public.dispensa_entra(text), public.dispensa_nuovo_codice(uuid), public.dispensa_esci(uuid, uuid), public.dispensa_apri(uuid) from public, anon;
grant execute on function public.dispensa_crea(text), public.dispensa_entra(text), public.dispensa_nuovo_codice(uuid), public.dispensa_esci(uuid, uuid), public.dispensa_apri(uuid) to authenticated;

commit;
notify pgrst, 'reload schema';
