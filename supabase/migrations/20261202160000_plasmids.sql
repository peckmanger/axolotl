-- Plasmids and primers (roadmap step 8).
--
--   plasmids  one row per construct: its name, how long it is, the sequence
--             when there is one, where it came from, a light set of
--             annotations (features and modification sites), and the name of
--             a map image or GenBank/SnapGene file kept in the Mac folder.
--   primers   one row per oligo: its sequence, direction, melting
--             temperature, what it binds, and which plasmids it belongs to.
--
-- Both are authored on the computer (the folder is the master), so the phone
-- reads them and does not write them. Rows are retired with deleted_at,
-- never removed. Safe to run more than once.

create table if not exists public.plasmids (
  id            uuid primary key,
  owner         uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name          text not null check (char_length(name) between 1 and 120),
  length        integer check (length is null or length between 0 and 2000000),
  -- Plain bases, upper case, no line breaks. Empty means "no sequence yet":
  -- the map still draws from the features, and no cut sites are worked out.
  sequence      text check (sequence is null or (char_length(sequence) <= 2000000 and sequence ~ '^[ACGTURYSWKMBDHVN]*$')),
  circular      boolean not null default true,
  source        text,
  selection     text,
  notes         text,
  -- [{ id, name, kind, start, end, strand, colour, note, cds_id, aa }]
  -- start and end are 1-based bases, inclusive; a feature may wrap the
  -- origin on a circular plasmid (end < start). Validated in the app.
  features      jsonb not null default '[]',
  -- The map image or sequence file in the Mac folder, under plasmids/files.
  file_name     text,
  original_name text,
  mime          text,
  bytes         bigint,
  project_ids   uuid[] not null default '{}',
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  deleted_at    timestamptz
);

create table if not exists public.primers (
  id          uuid primary key,
  owner       uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name        text not null check (char_length(name) between 1 and 120),
  sequence    text not null default '' check (char_length(sequence) <= 500 and sequence ~ '^[ACGTURYSWKMBDHVN]*$'),
  direction   text not null default 'fwd' check (direction in ('fwd', 'rev')),
  -- Worked out from the sequence, but editable: a supplier's figure wins.
  tm          numeric check (tm is null or tm between 0 and 120),
  binds       text,
  notes       text,
  plasmid_ids uuid[] not null default '{}',
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  deleted_at  timestamptz
);

drop trigger if exists plasmids_defaults on public.plasmids;
create trigger plasmids_defaults before insert or update on public.plasmids
  for each row execute function public.sync_row_defaults();
drop trigger if exists primers_defaults on public.primers;
create trigger primers_defaults before insert or update on public.primers
  for each row execute function public.sync_row_defaults();

create index if not exists plasmids_sync_idx on public.plasmids (owner, updated_at);
create index if not exists primers_sync_idx  on public.primers (owner, updated_at);

-- ---------------------------------------------------------------- row level security

do $$
declare
  t text;
begin
  foreach t in array array['plasmids', 'primers']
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
