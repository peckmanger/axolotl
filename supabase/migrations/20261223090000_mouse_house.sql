-- Mouse House (V2.M1.0): the colony as records.
--
--   mouse_cages   a cage with a permanent number (C-014), where it stands,
--                 and whether it is still in use.
--   mice          one row per mouse, with a permanent number (M-0248), your
--                 own lab number, how it is marked in its cage, and its
--                 details: sex, birth, strain, genotype, fur, parents, litter.
--   mouse_events  the history on a mouse's page: added, moved, changed,
--                 linked to an experiment, noted. Append-only: the database
--                 grants no update and no delete, so the record of which
--                 cages a mouse has been in cannot be rewritten.
--
-- marking_scheme is 'tail' today. 'ear' is reserved so another scheme can be
-- added later without changing the table; the app does not offer it.
--
-- Written from the phone as well: mice are moved in the animal room.
-- Safe to run more than once.

create table if not exists public.mouse_cages (
  id          uuid primary key,
  owner       uuid not null default auth.uid() references auth.users (id) on delete cascade,
  number      integer not null check (number > 0),
  name        text,
  location    text,
  closed_on   date,
  notes       text,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  deleted_at  timestamptz,
  unique (id, owner)
);

create table if not exists public.mice (
  id              uuid primary key,
  owner           uuid not null default auth.uid() references auth.users (id) on delete cascade,
  number          integer not null check (number > 0),
  lab_no          text,
  marking_scheme  text not null default 'tail' check (marking_scheme in ('tail', 'ear')),
  marking         integer check (marking is null or marking between 0 and 999),
  ear_tag         text,
  sex             text not null default 'unknown' check (sex in ('female', 'male', 'unknown')),
  born_on         date,
  arrived_on      date,
  strain          text,
  line            text,
  genotype        text,
  fur             text not null default 'black' check (fur in ('black', 'white', 'brown', 'other')),
  mother_id       uuid,
  father_id       uuid,
  litter          text,
  cage_id         uuid,
  status          text not null default 'active' check (status in ('active', 'breeding', 'study', 'left')),
  experiment_ref  uuid,
  responsible     text,
  features        text,
  notes           text,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  deleted_at      timestamptz,
  unique (id, owner),
  constraint mice_parents_not_self check (mother_id is distinct from id and father_id is distinct from id)
);

create table if not exists public.mouse_events (
  id              uuid primary key,
  owner           uuid not null default auth.uid() references auth.users (id) on delete cascade,
  mouse_id        uuid not null,
  kind            text not null check (kind in ('added', 'moved', 'changed', 'experiment', 'left', 'note', 'correction')),
  -- One line, already written out: "Moved from C-009 to C-014".
  text            text not null check (char_length(text) between 1 and 400),
  from_cage       uuid,
  to_cage         uuid,
  experiment_ref  uuid,
  at              timestamptz not null default now(),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);

-- A mouse can only sit in a cage of the same owner. Removing a cage leaves
-- the mouse without one; its history still says where it was.
alter table public.mice drop constraint if exists mice_cage_fk;
alter table public.mice add constraint mice_cage_fk
  foreign key (cage_id, owner) references public.mouse_cages (id, owner) on delete set null (cage_id);

-- No cascade: a mouse with a history cannot be removed from the database.
alter table public.mouse_events drop constraint if exists mouse_events_mouse_fk;
alter table public.mouse_events add constraint mouse_events_mouse_fk
  foreign key (mouse_id, owner) references public.mice (id, owner);

drop trigger if exists mouse_cages_defaults on public.mouse_cages;
create trigger mouse_cages_defaults before insert or update on public.mouse_cages
  for each row execute function public.sync_row_defaults();
drop trigger if exists mice_defaults on public.mice;
create trigger mice_defaults before insert or update on public.mice
  for each row execute function public.sync_row_defaults();

create index if not exists mouse_cages_sync_idx  on public.mouse_cages (owner, updated_at);
create index if not exists mice_sync_idx         on public.mice (owner, updated_at);
create index if not exists mice_cage             on public.mice (cage_id);
create index if not exists mouse_events_sync_idx on public.mouse_events (owner, updated_at);
create index if not exists mouse_events_mouse    on public.mouse_events (mouse_id, at);

do $$
declare
  t text;
begin
  foreach t in array array['mouse_cages', 'mice', 'mouse_events']
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('drop policy if exists "%1$s: read own" on public.%1$I', t);
    execute format('drop policy if exists "%1$s: insert own" on public.%1$I', t);
    execute format('drop policy if exists "%1$s: update own" on public.%1$I', t);
    execute format('drop policy if exists "%1$s: mfa required" on public.%1$I', t);
    execute format('create policy "%1$s: read own" on public.%1$I for select to authenticated
                      using (public.can_read(owner))', t);
    execute format('create policy "%1$s: insert own" on public.%1$I for insert to authenticated
                      with check (owner = (select auth.uid()))', t);
    execute format('create policy "%1$s: mfa required" on public.%1$I as restrictive for all to authenticated
                      using (public.is_aal2()) with check (public.is_aal2())', t);
    execute format('grant select, insert on public.%I to authenticated', t);
  end loop;
  foreach t in array array['mouse_cages', 'mice']
  loop
    execute format('create policy "%1$s: update own" on public.%1$I for update to authenticated
                      using (owner = (select auth.uid())) with check (owner = (select auth.uid()))', t);
    execute format('grant update on public.%I to authenticated', t);
  end loop;
end
$$;

-- Settings → Backup and security counts the new tables too.
create or replace function public.storage_usage()
returns table (kind text, rows bigint, bytes bigint)
language plpgsql
stable
security invoker
set search_path = public, pg_temp
as $$
declare
  t text;
begin
  foreach t in array array['projects', 'experiments', 'protocol_versions', 'runs', 'run_entries',
                           'calendar_events', 'tasks', 'notes', 'culture_lines', 'culture_log',
                           'plasmids', 'primers', 'reagents', 'reagent_lots', 'recipes',
                           'storage_units', 'sample_boxes', 'samples', 'sample_events',
                           'mouse_cages', 'mice', 'mouse_events',
                           'instruments', 'user_settings']
  loop
    if to_regclass(format('public.%I', t)) is null then
      continue;
    end if;
    return query execute format(
      'select %L::text, count(*)::bigint, coalesce(sum(pg_column_size(x.*)), 0)::bigint from public.%I x', t, t);
  end loop;
end
$$;

revoke all on function public.storage_usage() from anon, authenticated;
grant execute on function public.storage_usage() to authenticated;
