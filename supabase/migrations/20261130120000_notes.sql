-- Notes (roadmap step 5-1, request 17).
--
-- A note is one row with a Markdown body, so it exports to plain text and to
-- the folder without a second format to keep in step. Filing is a category,
-- an optional project, and tags; links to an experiment or a to-do are ids,
-- so renaming or renumbering either never breaks a note.
--
-- Safe to run more than once.

create table if not exists public.notes (
  id             uuid primary key,
  owner          uuid not null default auth.uid() references auth.users (id) on delete cascade,
  title          text not null default '',
  body           text not null default '',
  category       text,
  project_id     uuid,
  experiment_ref uuid,
  task_ref       uuid,
  tags           text[] not null default '{}',
  pinned         boolean not null default false,
  due            date,
  -- Set by the app on every save, so "newest first" works offline too, where
  -- the server's updated_at is not known yet.
  edited_at      timestamptz not null default now(),
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  deleted_at     timestamptz
);

drop trigger if exists notes_defaults on public.notes;
create trigger notes_defaults before insert or update on public.notes
  for each row execute function public.sync_row_defaults();

create index if not exists notes_sync_idx   on public.notes (owner, updated_at);
create index if not exists notes_project    on public.notes (owner, project_id);
create index if not exists notes_experiment on public.notes (owner, experiment_ref);

-- ---------------------------------------------------------------- row level security

alter table public.notes enable row level security;
revoke all on public.notes from anon, authenticated;

drop policy if exists "notes: read own"     on public.notes;
drop policy if exists "notes: insert own"   on public.notes;
drop policy if exists "notes: update own"   on public.notes;
drop policy if exists "notes: mfa required" on public.notes;

create policy "notes: read own" on public.notes for select to authenticated
  using (public.can_read(owner));
create policy "notes: insert own" on public.notes for insert to authenticated
  with check (owner = (select auth.uid()));
create policy "notes: update own" on public.notes for update to authenticated
  using (owner = (select auth.uid())) with check (owner = (select auth.uid()));
create policy "notes: mfa required" on public.notes as restrictive for all to authenticated
  using (public.is_aal2()) with check (public.is_aal2());

grant select, insert, update on public.notes to authenticated;
