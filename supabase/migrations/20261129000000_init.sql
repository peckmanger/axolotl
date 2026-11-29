-- Lab Companion · Phase 1 spine schema
--
-- Storage model: the Mac folder is the master. Supabase holds the synced
-- run-time view the phone needs (runnable protocol versions, calendar, to-dos)
-- and relays runs logged on the phone back to the Mac.
--
-- Rules enforced here, not only in the app:
--   * Every row belongs to one owner, and RLS only shows a user their own rows.
--   * Every data table also requires an MFA-verified session (aal2).
--   * A locked protocol version can never change.
--   * A run's protocol snapshot can never change, and runs cannot be deleted.
--   * Run entries (step checks, notes, deviations) are append-only.
--   * updated_at is set by the server, so it is a safe sync cursor.

-- ---------------------------------------------------------------- helpers

create or replace function public.is_aal2()
returns boolean
language sql stable
set search_path = ''
as $$
  select coalesce(auth.jwt() ->> 'aal', '') = 'aal2'
$$;

-- All read access goes through this one function. Single-user today. To let
-- labmates read shared rows later, add a shares table and extend this
-- function; no policy needs rewriting. Writes stay owner-only.
create or replace function public.can_read(row_owner uuid)
returns boolean
language sql stable
set search_path = ''
as $$
  select row_owner = auth.uid()
$$;

-- Sets server timestamps and stops a row moving to another owner.
create or replace function public.sync_row_defaults()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    new.created_at := now();
    new.updated_at := now();
  else
    if new.id is distinct from old.id then
      raise exception 'id cannot change' using errcode = 'check_violation';
    end if;
    new.owner := old.owner;
    new.created_at := old.created_at;
    new.updated_at := now();
  end if;
  return new;
end
$$;

-- ---------------------------------------------------------------- profiles

create table public.profiles (
  id           uuid primary key references auth.users (id) on delete cascade,
  display_name text,
  created_at   timestamptz not null default now()
);

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id) values (new.id) on conflict do nothing;
  return new;
end
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

alter table public.profiles enable row level security;
create policy "profiles: read own" on public.profiles
  for select to authenticated using (id = (select auth.uid()));
create policy "profiles: update own" on public.profiles
  for update to authenticated using (id = (select auth.uid())) with check (id = (select auth.uid()));
create policy "profiles: mfa required" on public.profiles
  as restrictive for all to authenticated using (public.is_aal2()) with check (public.is_aal2());

-- ---------------------------------------------------------------- synced tables

create table public.projects (
  id         uuid primary key,
  owner      uuid not null default auth.uid() references auth.users (id) on delete cascade,
  code       text,
  name       text not null,
  colour     text,
  status     text,
  due_date   date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);

-- Only locked (runnable) versions are normally published from the Mac, but a
-- draft is allowed so a preview run can be tested on the phone.
create table public.protocol_versions (
  id             uuid primary key,
  owner          uuid not null default auth.uid() references auth.users (id) on delete cascade,
  template_id    uuid not null,
  version_no     integer not null check (version_no > 0),
  name           text not null,
  folder         text,
  tags           text[] not null default '{}',
  modules        jsonb not null default '[]'::jsonb,
  schema_version integer not null default 1,
  locked         boolean not null default false,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  deleted_at     timestamptz,
  unique (owner, template_id, version_no)
);

create table public.runs (
  id                  uuid primary key,
  owner               uuid not null default auth.uid() references auth.users (id) on delete cascade,
  protocol_version_id uuid references public.protocol_versions (id),
  experiment_ref      text,
  protocol_snapshot   jsonb not null,
  status              text not null default 'running'
                      check (status in ('running', 'paused', 'finished', 'abandoned')),
  started_at          timestamptz not null,
  finished_at         timestamptz,
  device              text,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  deleted_at          timestamptz
);

create table public.run_entries (
  id          uuid primary key,
  owner       uuid not null default auth.uid() references auth.users (id) on delete cascade,
  run_id      uuid not null references public.runs (id) on delete cascade,
  kind        text not null check (kind in ('step_done', 'step_undone', 'note', 'deviation', 'timer', 'value')),
  step_id     text,
  body        jsonb not null default '{}'::jsonb,
  recorded_at timestamptz not null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  deleted_at  timestamptz
);
create index run_entries_run_idx on public.run_entries (run_id);

create table public.calendar_events (
  id         uuid primary key,
  owner      uuid not null default auth.uid() references auth.users (id) on delete cascade,
  project_id uuid,
  kind       text not null default 'event',
  title      text not null,
  starts_at  timestamptz not null,
  ends_at    timestamptz,
  all_day    boolean not null default false,
  rrule      text,
  notes      text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);

create table public.tasks (
  id         uuid primary key,
  owner      uuid not null default auth.uid() references auth.users (id) on delete cascade,
  project_id uuid,
  title      text not null,
  due        date,
  done       boolean not null default false,
  done_at    timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);

-- ---------------------------------------------------------------- integrity rules

create or replace function public.protect_locked_protocol_version()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if old.locked and (
       new.template_id    is distinct from old.template_id
    or new.version_no     is distinct from old.version_no
    or new.name           is distinct from old.name
    or new.modules        is distinct from old.modules
    or new.schema_version is distinct from old.schema_version
    or new.locked         is distinct from old.locked
  ) then
    raise exception 'protocol version % is locked and cannot be changed', old.id
      using errcode = 'check_violation';
  end if;
  return new;
end
$$;

create or replace function public.protect_run_snapshot()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    if new.protocol_version_id is not null and not exists (
      select 1 from public.protocol_versions v
      where v.id = new.protocol_version_id and v.locked
    ) then
      raise exception 'a run must start from a locked protocol version'
        using errcode = 'check_violation';
    end if;
    return new;
  end if;

  if new.protocol_snapshot   is distinct from old.protocol_snapshot
  or new.protocol_version_id is distinct from old.protocol_version_id
  or new.started_at          is distinct from old.started_at then
    raise exception 'the protocol snapshot of run % is immutable', old.id
      using errcode = 'check_violation';
  end if;
  if old.status in ('finished', 'abandoned') and new.status is distinct from old.status then
    raise exception 'run % is closed', old.id using errcode = 'check_violation';
  end if;
  return new;
end
$$;

create trigger protocol_versions_defaults before insert or update on public.protocol_versions
  for each row execute function public.sync_row_defaults();
create trigger protocol_versions_locked before update on public.protocol_versions
  for each row execute function public.protect_locked_protocol_version();

create trigger runs_defaults before insert or update on public.runs
  for each row execute function public.sync_row_defaults();
create trigger runs_snapshot before insert or update on public.runs
  for each row execute function public.protect_run_snapshot();

create trigger run_entries_defaults before insert on public.run_entries
  for each row execute function public.sync_row_defaults();

create trigger projects_defaults before insert or update on public.projects
  for each row execute function public.sync_row_defaults();
create trigger calendar_events_defaults before insert or update on public.calendar_events
  for each row execute function public.sync_row_defaults();
create trigger tasks_defaults before insert or update on public.tasks
  for each row execute function public.sync_row_defaults();

-- ---------------------------------------------------------------- sync indexes

create index projects_sync_idx          on public.projects (owner, updated_at);
create index protocol_versions_sync_idx on public.protocol_versions (owner, updated_at);
create index runs_sync_idx              on public.runs (owner, updated_at);
create index run_entries_sync_idx       on public.run_entries (owner, updated_at);
create index calendar_events_sync_idx   on public.calendar_events (owner, updated_at);
create index tasks_sync_idx             on public.tasks (owner, updated_at);

-- ---------------------------------------------------------------- row level security

do $$
declare
  t text;
begin
  foreach t in array array['projects', 'protocol_versions', 'runs', 'run_entries', 'calendar_events', 'tasks']
  loop
    execute format('alter table public.%I enable row level security', t);
    -- Start from nothing (Supabase grants ALL by default), then grant exactly what is needed.
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format(
      'create policy "%1$s: read own" on public.%1$I for select to authenticated
         using (public.can_read(owner))', t);
    execute format(
      'create policy "%1$s: insert own" on public.%1$I for insert to authenticated
         with check (owner = (select auth.uid()))', t);
    execute format(
      'create policy "%1$s: mfa required" on public.%1$I as restrictive for all to authenticated
         using (public.is_aal2()) with check (public.is_aal2())', t);
  end loop;

  -- Rows are retired with deleted_at, never hard-deleted by the app.
  foreach t in array array['projects', 'protocol_versions', 'runs', 'calendar_events', 'tasks']
  loop
    execute format(
      'create policy "%1$s: update own" on public.%1$I for update to authenticated
         using (owner = (select auth.uid())) with check (owner = (select auth.uid()))', t);
    execute format('grant select, insert, update on public.%I to authenticated', t);
  end loop;
end
$$;

-- Run entries are append-only: no update or delete for anyone using the API.
grant select, insert on public.run_entries to authenticated;

revoke all on public.profiles from anon, authenticated;
grant select, update (display_name) on public.profiles to authenticated;

-- ---------------------------------------------------------------- MFA recovery codes
--
-- Only SHA-256 hashes are stored. Codes are created and replaced in an aal2
-- session. Redeeming one happens in the redeem-recovery-code edge function,
-- which uses the service role to remove the lost authenticator.

create table public.mfa_recovery_codes (
  id         uuid primary key default gen_random_uuid(),
  owner      uuid not null default auth.uid() references auth.users (id) on delete cascade,
  code_hash  text not null check (code_hash ~ '^[0-9a-f]{64}$'),
  created_at timestamptz not null default now(),
  used_at    timestamptz,
  unique (owner, code_hash)
);

alter table public.mfa_recovery_codes enable row level security;
revoke all on public.mfa_recovery_codes from anon, authenticated;
grant select (id, owner, created_at, used_at), insert, delete on public.mfa_recovery_codes to authenticated;

create policy "recovery codes: read own" on public.mfa_recovery_codes
  for select to authenticated using (owner = (select auth.uid()));
create policy "recovery codes: insert own with mfa" on public.mfa_recovery_codes
  for insert to authenticated with check (owner = (select auth.uid()) and public.is_aal2());
create policy "recovery codes: delete own with mfa" on public.mfa_recovery_codes
  for delete to authenticated using (owner = (select auth.uid()) and public.is_aal2());

-- Replaces the caller's codes in one transaction. Runs as the caller, so RLS
-- (including the aal2 requirement) applies.
create or replace function public.replace_recovery_codes(code_hashes text[])
returns integer
language plpgsql
security invoker
set search_path = ''
as $$
declare
  n integer;
begin
  if array_length(code_hashes, 1) is null or array_length(code_hashes, 1) < 8 then
    raise exception 'at least 8 recovery codes are required' using errcode = 'check_violation';
  end if;
  delete from public.mfa_recovery_codes where owner = auth.uid();
  insert into public.mfa_recovery_codes (owner, code_hash)
    select auth.uid(), h from unnest(code_hashes) as h;
  get diagnostics n = row_count;
  return n;
end
$$;

revoke all on function public.replace_recovery_codes(text[]) from public, anon;
grant execute on function public.replace_recovery_codes(text[]) to authenticated;
