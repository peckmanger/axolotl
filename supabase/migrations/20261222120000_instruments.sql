-- Instruments (V2.20.0): the machines in the lab as records, so a step can
-- point at one and a run can record which machine it actually was.
--
--   instruments  name ("37 °C CO₂, room 4.12"), what kind of machine it is,
--                maker, model, serial, where it stands, when it was last
--                serviced and when the next service is due, and whether it is
--                out of action.
--
-- Written from either device: a machine is taken out of action at the bench,
-- not at the desk. Rows are retired with deleted_at rather than removed, so a
-- protocol that pointed at an old machine still says which one it was.
-- Safe to run more than once.

create table if not exists public.instruments (
  id             uuid primary key,
  owner          uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name           text not null check (char_length(name) between 1 and 160),
  type           text not null default 'other'
                 check (type in ('incubator', 'microscope', 'centrifuge', 'thermocycler', 'gel_system',
                                 'imager', 'spectrophotometer', 'balance', 'hood', 'shaker',
                                 'water_bath', 'freezer', 'other')),
  manufacturer   text,
  model          text,
  serial         text,
  location       text,
  serviced_on    date,
  service_due    date,
  out_of_action  boolean not null default false,
  notes          text,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  deleted_at     timestamptz,
  unique (id, owner)
);

drop trigger if exists instruments_defaults on public.instruments;
create trigger instruments_defaults before insert or update on public.instruments
  for each row execute function public.sync_row_defaults();

create index if not exists instruments_sync_idx on public.instruments (owner, updated_at);

do $$
begin
  execute 'alter table public.instruments enable row level security';
  execute 'revoke all on public.instruments from anon, authenticated';
  execute 'drop policy if exists "instruments: read own" on public.instruments';
  execute 'drop policy if exists "instruments: insert own" on public.instruments';
  execute 'drop policy if exists "instruments: update own" on public.instruments';
  execute 'drop policy if exists "instruments: mfa required" on public.instruments';
  execute 'create policy "instruments: read own" on public.instruments for select to authenticated
             using (public.can_read(owner))';
  execute 'create policy "instruments: insert own" on public.instruments for insert to authenticated
             with check (owner = (select auth.uid()))';
  execute 'create policy "instruments: update own" on public.instruments for update to authenticated
             using (owner = (select auth.uid())) with check (owner = (select auth.uid()))';
  execute 'create policy "instruments: mfa required" on public.instruments as restrictive for all to authenticated
             using (public.is_aal2()) with check (public.is_aal2())';
  execute 'grant select, insert, update on public.instruments to authenticated';
end
$$;
