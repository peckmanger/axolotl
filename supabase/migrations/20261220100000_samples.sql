-- Personal storage (V2.13.0): your own freezers, the boxes in them, and the
-- samples in the boxes.
--
--   storage_units  a freezer, fridge, nitrogen tank or shelf, named with the
--                  lab's own number ("F3") and given a type.
--   sample_boxes   one box in one unit, with its grid (9 x 9 is the usual
--                  cryobox) and where in the unit it sits.
--   samples        one tube. `number` is permanent and never reused, so
--                  S-0248 means the same tube for ever; `own_ref` is your own
--                  label beside it. A sample sits in one position of one box,
--                  or nowhere yet.
--
-- All three may be written from the phone: a tube is taken out and put back
-- at the bench. Rows are retired with deleted_at, never removed — a number
-- that has been handed out must stay handed out. Safe to run more than once.

create table if not exists public.storage_units (
  id          uuid primary key,
  owner       uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name        text not null check (char_length(name) between 1 and 120),
  kind        text not null default 'freezer_minus80'
              check (kind in ('freezer_minus80', 'freezer_minus150', 'freezer_minus20', 'fridge', 'nitrogen', 'room')),
  location    text,
  notes       text,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  deleted_at  timestamptz,
  -- So a box can be tied to a unit of the SAME owner (see below).
  unique (id, owner)
);

create table if not exists public.sample_boxes (
  id          uuid primary key,
  owner       uuid not null default auth.uid() references auth.users (id) on delete cascade,
  unit_id     uuid not null,
  name        text not null check (char_length(name) between 1 and 120),
  rows        integer not null default 9 check (rows between 1 and 20),
  cols        integer not null default 9 check (cols between 1 and 25),
  place       text,
  notes       text,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  deleted_at  timestamptz,
  unique (id, owner)
);

create table if not exists public.samples (
  id              uuid primary key,
  owner           uuid not null default auth.uid() references auth.users (id) on delete cascade,
  -- Permanent and never reused, counted per owner.
  number          integer not null check (number between 1 and 1000000),
  own_ref         text,
  name            text not null check (char_length(name) between 1 and 200),
  kind            text not null default 'other'
                  check (kind in ('dna', 'rna', 'plasmid', 'protein', 'cells', 'parasite', 'bacteria', 'other')),
  box_id          uuid,
  -- A1 … T25, or null while the sample has no place yet.
  position        text check (position is null or position ~ '^[A-T][0-9]{1,2}$'),
  stored_on       date,
  owner_name      text,
  project_id      uuid,
  experiment_ref  uuid,
  notes           text,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  deleted_at      timestamptz,
  unique (owner, number)
);

drop trigger if exists storage_units_defaults on public.storage_units;
create trigger storage_units_defaults before insert or update on public.storage_units
  for each row execute function public.sync_row_defaults();
drop trigger if exists sample_boxes_defaults on public.sample_boxes;
create trigger sample_boxes_defaults before insert or update on public.sample_boxes
  for each row execute function public.sync_row_defaults();
drop trigger if exists samples_defaults on public.samples;
create trigger samples_defaults before insert or update on public.samples
  for each row execute function public.sync_row_defaults();

-- A box belongs to a unit of the same owner, and a sample to a box of the
-- same owner, enforced by the keys themselves.
do $$
begin
  alter table public.sample_boxes
    add constraint sample_boxes_unit_fkey foreign key (unit_id, owner) references public.storage_units (id, owner);
exception when duplicate_object then
  null;
end
$$;

do $$
begin
  alter table public.samples
    add constraint samples_box_fkey foreign key (box_id, owner) references public.sample_boxes (id, owner);
exception when duplicate_object then
  null;
end
$$;

-- One tube per position, counting only samples that are still there.
create unique index if not exists samples_one_per_position
  on public.samples (box_id, position)
  where box_id is not null and position is not null and deleted_at is null;

create index if not exists storage_units_sync_idx on public.storage_units (owner, updated_at);
create index if not exists sample_boxes_sync_idx  on public.sample_boxes (owner, updated_at);
create index if not exists samples_sync_idx       on public.samples (owner, updated_at);
create index if not exists sample_boxes_unit      on public.sample_boxes (unit_id);
create index if not exists samples_box            on public.samples (box_id);

do $$
declare
  t text;
begin
  foreach t in array array['storage_units', 'sample_boxes', 'samples']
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
