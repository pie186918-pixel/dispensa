-- Dispensa: livello delle confezioni, durata abituale e lista della spesa.
-- Esegui dopo cucine-condivise.sql. Aggiunge soltanto: non cancella e non modifica i dati che ci sono.
-- Si può rieseguire.

alter table public.dispensa_articoli
  add column if not exists livello text not null default 'pieno' check (livello in ('pieno','meta','quasi')),
  add column if not exists livello_il date,                        -- quando qualcuno ha segnato il livello
  add column if not exists no_spesa boolean not null default false; -- "non metterlo nella lista"

-- Quanti giorni sono durate le ultime confezioni finite (al massimo 8)
alter table public.dispensa_storico add column if not exists durate int[] not null default '{}';

create table if not exists public.dispensa_spesa (
  id uuid primary key default gen_random_uuid(),
  cucina_id uuid not null references public.dispensa_cucine(id) on delete cascade,
  nome text not null check (char_length(btrim(nome)) between 1 and 80),
  quantita numeric not null default 1 check (quantita > 0),
  unita text not null default 'pz' check (unita in ('pz','g','kg','ml','l')),
  spazio_id uuid references public.dispensa_spazi(id) on delete set null, -- dove rimetterlo
  preso boolean not null default false,
  creato timestamptz not null default now()
);
create unique index if not exists dispensa_spesa_nome on public.dispensa_spesa(cucina_id, lower(btrim(nome)));
create index if not exists dispensa_spesa_spazio on public.dispensa_spesa(spazio_id);

alter table public.dispensa_spesa enable row level security;
do $$ begin
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'dispensa_spesa') then
    create policy "solo le mie cucine" on public.dispensa_spesa for all to authenticated
      using (dispensa_interno.dentro(cucina_id)) with check (dispensa_interno.dentro(cucina_id));
  end if;
end $$;
revoke all on public.dispensa_spesa from anon;
grant select, insert, update, delete on public.dispensa_spesa to authenticated;

-- "Finito": toglie l'articolo e, se non era scaduto, impara quanti giorni è durato
create or replace function public.dispensa_finito(p_articolo uuid)
returns void language plpgsql set search_path = public as $$
declare a public.dispensa_articoli; oggi date := (now() at time zone 'Europe/Rome')::date;
begin
  delete from public.dispensa_articoli where id = p_articolo returning * into a;
  if not found then return; end if;
  if oggi > a.messo_il and (a.scadenza is null or a.scadenza >= oggi) then
    update public.dispensa_storico
      set durate = (array_append(durate, oggi - a.messo_il))[greatest(1, cardinality(durate) - 6):]
      where cucina_id = a.cucina_id and chiave = lower(btrim(a.nome));
  end if;
end; $$;
revoke execute on function public.dispensa_finito(uuid) from public, anon;
grant execute on function public.dispensa_finito(uuid) to authenticated;

notify pgrst, 'reload schema';
