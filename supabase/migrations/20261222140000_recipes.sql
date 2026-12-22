-- The recipe book (V2.26.0): the media, buffers and solutions you make
-- yourself, as records rather than a line in a notebook.
--
--   recipes  name, what kind it is, your tags, the volume it is written for,
--            its components as JSON (each either a stock to dilute or
--            something weighed in), the diluent, pH, how it is sterilised,
--            how it is stored, how long it keeps, how long it takes to make,
--            the method and where it came from.
--
-- The components are JSON rather than a table of their own: a recipe is read
-- and written whole, never queried component by component, and one row keeps
-- the folder file readable. Either device may write one — a recipe is often
-- corrected at the bench. Rows are retired with deleted_at, never removed, so
-- a run that used a recipe still says which one.
-- Safe to run more than once.

create table if not exists public.recipes (
  id               uuid primary key,
  owner            uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name             text not null check (char_length(name) between 1 and 160),
  kind             text not null default 'other'
                   check (kind in ('medium', 'buffer', 'solution', 'gel', 'other')),
  tags             text[] not null default '{}' check (array_length(tags, 1) is null or array_length(tags, 1) <= 20),
  volume           numeric not null default 500 check (volume > 0),
  volume_unit      text not null default 'mL' check (volume_unit in ('L', 'mL', 'µL')),
  components       jsonb not null default '[]' check (jsonb_typeof(components) = 'array' and octet_length(components::text) <= 60000),
  diluent          text,
  ph               text,
  sterilise        text,
  storage          text,
  shelf_life_days  integer check (shelf_life_days is null or shelf_life_days between 0 and 3650),
  prep_minutes     integer check (prep_minutes is null or prep_minutes between 0 and 10080),
  steps            text,
  source           text,
  notes            text,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  deleted_at       timestamptz,
  unique (id, owner)
);

drop trigger if exists recipes_defaults on public.recipes;
create trigger recipes_defaults before insert or update on public.recipes
  for each row execute function public.sync_row_defaults();

create index if not exists recipes_sync_idx on public.recipes (owner, updated_at);

do $$
begin
  execute 'alter table public.recipes enable row level security';
  execute 'revoke all on public.recipes from anon, authenticated';
  execute 'drop policy if exists "recipes: read own" on public.recipes';
  execute 'drop policy if exists "recipes: insert own" on public.recipes';
  execute 'drop policy if exists "recipes: update own" on public.recipes';
  execute 'drop policy if exists "recipes: mfa required" on public.recipes';
  execute 'create policy "recipes: read own" on public.recipes for select to authenticated
             using (public.can_read(owner))';
  execute 'create policy "recipes: insert own" on public.recipes for insert to authenticated
             with check (owner = (select auth.uid()))';
  execute 'create policy "recipes: update own" on public.recipes for update to authenticated
             using (owner = (select auth.uid())) with check (owner = (select auth.uid()))';
  execute 'create policy "recipes: mfa required" on public.recipes as restrictive for all to authenticated
             using (public.is_aal2()) with check (public.is_aal2())';
  execute 'grant select, insert, update on public.recipes to authenticated';
end
$$;
