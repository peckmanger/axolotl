-- Axolotl · Phase 2, step 1: experiments
--
-- Experiments belong to a project and get codes like 1-1, 1-2. They name the
-- protocol to run; the run itself (step 2) freezes a snapshot of it.
-- Same rules as the other synced tables: owner-only, aal2, server timestamps,
-- retired with deleted_at rather than deleted.

create table if not exists public.experiments (
  id                   uuid primary key,
  owner                uuid not null default auth.uid() references auth.users (id) on delete cascade,
  project_id           uuid not null,
  code                 text,
  name                 text not null,
  status               text not null default 'planned'
                       check (status in ('planned', 'running', 'done', 'cancelled')),
  planned_date         date,
  protocol_template_id uuid,
  notes                text,
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now(),
  deleted_at           timestamptz
);

alter table public.projects add column if not exists notes text;

drop trigger if exists experiments_defaults on public.experiments;
create trigger experiments_defaults before insert or update on public.experiments
  for each row execute function public.sync_row_defaults();

create index if not exists experiments_sync_idx on public.experiments (owner, updated_at);

alter table public.experiments enable row level security;
revoke all on public.experiments from anon, authenticated;
grant select, insert, update on public.experiments to authenticated;

drop policy if exists "experiments: read own" on public.experiments;
drop policy if exists "experiments: insert own" on public.experiments;
drop policy if exists "experiments: update own" on public.experiments;
drop policy if exists "experiments: mfa required" on public.experiments;

create policy "experiments: read own" on public.experiments
  for select to authenticated using (public.can_read(owner));
create policy "experiments: insert own" on public.experiments
  for insert to authenticated with check (owner = (select auth.uid()));
create policy "experiments: update own" on public.experiments
  for update to authenticated using (owner = (select auth.uid())) with check (owner = (select auth.uid()));
create policy "experiments: mfa required" on public.experiments
  as restrictive for all to authenticated using (public.is_aal2()) with check (public.is_aal2());
