-- Reagents, lots and the chemical shelf (roadmap: reagents step).
--
--   reagents       what you keep: a chemical, an enzyme, an antibody, a kit,
--                  a buffer. Supplier, catalogue number, and for chemicals the
--                  molar mass, so the molarity calculator finds it by name.
--   reagent_lots   each bottle or batch of a reagent: lot number, when it
--                  arrived, when it was opened, when it expires, and how long
--                  it keeps once opened. Expiry warnings come from these.
--   run_entries.lot_id
--                  which lot a run used at a reagent step. The entry also
--                  keeps a copy of the lot number, supplier and expiry, so the
--                  lab book still answers "which batch was this?" if the lot
--                  is later edited or retired.
--
-- Both tables may be written from the phone (a new bottle is opened at the
-- bench). Rows are retired with deleted_at, never removed. Safe to run more
-- than once.

create table if not exists public.reagents (
  id            uuid primary key,
  owner         uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name          text not null check (char_length(name) between 1 and 200),
  category      text not null default 'chemical'
                check (category in ('chemical', 'enzyme', 'antibody', 'kit', 'buffer', 'medium', 'biological', 'other')),
  supplier      text,
  catalogue_no  text,
  mw            numeric check (mw is null or (mw > 0 and mw < 100000000)),
  formula       text,
  cas           text,
  storage       text,
  location      text,
  -- Warn this many days before a lot expires.
  warn_days     integer not null default 30 check (warn_days between 0 and 365),
  notes         text,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  deleted_at    timestamptz,
  -- So a lot can be tied to a reagent of the SAME owner (see below).
  unique (id, owner)
);

create table if not exists public.reagent_lots (
  id                uuid primary key,
  owner             uuid not null default auth.uid() references auth.users (id) on delete cascade,
  reagent_id        uuid not null,
  lot_no            text not null check (char_length(lot_no) between 1 and 120),
  supplier          text,
  received_on       date,
  opened_on         date,
  expires_on        date,
  -- "Use within N days of opening": the lot then expires at whichever comes first.
  use_within_days   integer check (use_within_days is null or use_within_days between 1 and 3650),
  status            text not null default 'in_stock' check (status in ('in_stock', 'in_use', 'finished')),
  amount            text,
  location          text,
  notes             text,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  deleted_at        timestamptz
);

drop trigger if exists reagents_defaults on public.reagents;
create trigger reagents_defaults before insert or update on public.reagents
  for each row execute function public.sync_row_defaults();
drop trigger if exists reagent_lots_defaults on public.reagent_lots;
create trigger reagent_lots_defaults before insert or update on public.reagent_lots
  for each row execute function public.sync_row_defaults();

-- A lot belongs to a reagent of the same owner, enforced by the key itself.
do $$
begin
  alter table public.reagent_lots
    add constraint reagent_lots_reagent_fkey foreign key (reagent_id, owner) references public.reagents (id, owner);
exception when duplicate_object then
  null;
end
$$;

create index if not exists reagents_sync_idx     on public.reagents (owner, updated_at);
create index if not exists reagent_lots_sync_idx on public.reagent_lots (owner, updated_at);
create index if not exists reagent_lots_reagent  on public.reagent_lots (reagent_id);

do $$
declare
  t text;
begin
  foreach t in array array['reagents', 'reagent_lots']
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('drop policy if exists "%1$s: read own" on public.%1$I', t);
    execute format('drop policy if exists "%1$s: insert own" on public.%1$I', t);
    execute format('drop policy if exists "%1$s: update own" on public.%1$I', t);
    execute format('drop policy if exists "%1$s: mfa required" on public.%1$I', t);
    execute format(
      'create policy "%1$s: read own" on public.%1$I for select to authenticated
         using (public.can_read(owner))', t);
    execute format(
      'create policy "%1$s: insert own" on public.%1$I for insert to authenticated
         with check (owner = (select auth.uid()))', t);
    execute format(
      'create policy "%1$s: update own" on public.%1$I for update to authenticated
         using (owner = (select auth.uid())) with check (owner = (select auth.uid()))', t);
    execute format(
      'create policy "%1$s: mfa required" on public.%1$I as restrictive for all to authenticated
         using (public.is_aal2()) with check (public.is_aal2())', t);
    execute format('grant select, insert, update on public.%I to authenticated', t);
  end loop;
end
$$;

-- The lot a run entry recorded. Run entries stay append-only, so this is set
-- once, on insert, and never changes. No foreign key on purpose: a run entry
-- logged on the phone may reach the server before the Mac has published a
-- lot it just created, and a lab book entry must never be refused for that.
alter table public.run_entries add column if not exists lot_id uuid;
create index if not exists run_entries_lot on public.run_entries (lot_id) where lot_id is not null;
