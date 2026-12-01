-- Notifications and reminders (roadmap step 6).
--
--   devices    one row per phone or computer that may receive notifications,
--              with what it wants (prefs) and its Web Push subscription.
--   push_jobs  notifications waiting for a time: a timer that ends at 14:32
--              is one row, sent by the push function when 14:32 comes.
--
-- The morning summary (to-dos, cultures) and the evening check (runs still
-- open) are not stored as jobs: the push function works them out from the
-- data every 15 minutes, in each device's own time zone.
--
-- Scheduling uses pg_cron and pg_net, and the push function's address and a
-- shared secret are kept in Vault. None of that can be set up by a migration
-- (the address is your project's), so it is one call after this file has run:
--
--   select public.axolotl_push_setup('https://<your-project-ref>.supabase.co');
--
-- SETUP.md, Part 15 walks through it. Safe to run more than once.

-- ---------------------------------------------------------------- devices

create table if not exists public.devices (
  id             uuid primary key,
  owner          uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name           text not null default '' check (char_length(name) <= 80),
  platform       text check (char_length(platform) <= 20),
  timezone       text not null default 'UTC' check (char_length(timezone) <= 64),
  prefs          jsonb not null default '{}'::jsonb,
  push_endpoint  text check (push_endpoint is null or (push_endpoint like 'https://%' and char_length(push_endpoint) <= 1024)),
  push_p256dh    text check (char_length(push_p256dh) <= 128),
  push_auth      text check (char_length(push_auth) <= 64),
  last_seen_at   timestamptz,
  -- Written by the push function only (no API grant): the day each summary
  -- last went out, so a device gets at most one of each per day.
  last_morning_on date,
  last_evening_on date,
  push_failed_at  timestamptz,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  deleted_at     timestamptz
);

drop trigger if exists devices_defaults on public.devices;
create trigger devices_defaults before insert or update on public.devices
  for each row execute function public.sync_row_defaults();

create index if not exists devices_owner on public.devices (owner);

alter table public.devices enable row level security;
revoke all on public.devices from anon, authenticated;

drop policy if exists "devices: read own"     on public.devices;
drop policy if exists "devices: insert own"   on public.devices;
drop policy if exists "devices: update own"   on public.devices;
drop policy if exists "devices: delete own"   on public.devices;
drop policy if exists "devices: mfa required" on public.devices;

create policy "devices: read own" on public.devices for select to authenticated
  using (owner = (select auth.uid()));
create policy "devices: insert own" on public.devices for insert to authenticated
  with check (owner = (select auth.uid()));
create policy "devices: update own" on public.devices for update to authenticated
  using (owner = (select auth.uid())) with check (owner = (select auth.uid()));
create policy "devices: delete own" on public.devices for delete to authenticated
  using (owner = (select auth.uid()));
create policy "devices: mfa required" on public.devices as restrictive for all to authenticated
  using (public.is_aal2()) with check (public.is_aal2());

grant select on public.devices to authenticated;
grant insert (id, name, platform, timezone, prefs, push_endpoint, push_p256dh, push_auth, last_seen_at, deleted_at) on public.devices to authenticated;
grant update (name, platform, timezone, prefs, push_endpoint, push_p256dh, push_auth, last_seen_at, deleted_at) on public.devices to authenticated;
grant delete on public.devices to authenticated;

-- ---------------------------------------------------------------- push jobs

create table if not exists public.push_jobs (
  -- The timer's own id, so the phone and the computer scheduling the same
  -- timer make one job, not two.
  id          uuid primary key,
  owner       uuid not null default auth.uid() references auth.users (id) on delete cascade,
  kind        text not null default 'timer' check (kind in ('timer')),
  fire_at     timestamptz not null,
  title       text not null check (char_length(title) between 1 and 120),
  body        text not null default '' check (char_length(body) <= 300),
  -- An in-app path such as /runs/<id>?step=3, opened when the notification is tapped.
  url         text not null default '/' check (url ~ '^/[A-Za-z0-9/_?=&.-]*$' and char_length(url) <= 200),
  cancelled   boolean not null default false,
  sent_at     timestamptz,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

-- Moving a timer's end time makes it a new, unsent job again.
create or replace function public.push_job_defaults()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' and new.fire_at is distinct from old.fire_at then
    new.sent_at := null;
  end if;
  return new;
end
$$;
revoke execute on function public.push_job_defaults() from public, anon, authenticated;

drop trigger if exists push_jobs_defaults on public.push_jobs;
create trigger push_jobs_defaults before insert or update on public.push_jobs
  for each row execute function public.sync_row_defaults();
drop trigger if exists push_jobs_resend on public.push_jobs;
create trigger push_jobs_resend before update on public.push_jobs
  for each row execute function public.push_job_defaults();

create index if not exists push_jobs_due on public.push_jobs (fire_at) where sent_at is null and not cancelled;

alter table public.push_jobs enable row level security;
revoke all on public.push_jobs from anon, authenticated;

drop policy if exists "push_jobs: read own"     on public.push_jobs;
drop policy if exists "push_jobs: insert own"   on public.push_jobs;
drop policy if exists "push_jobs: update own"   on public.push_jobs;
drop policy if exists "push_jobs: mfa required" on public.push_jobs;

create policy "push_jobs: read own" on public.push_jobs for select to authenticated
  using (owner = (select auth.uid()));
create policy "push_jobs: insert own" on public.push_jobs for insert to authenticated
  with check (owner = (select auth.uid()));
create policy "push_jobs: update own" on public.push_jobs for update to authenticated
  using (owner = (select auth.uid())) with check (owner = (select auth.uid()));
create policy "push_jobs: mfa required" on public.push_jobs as restrictive for all to authenticated
  using (public.is_aal2()) with check (public.is_aal2());

grant select on public.push_jobs to authenticated;
grant insert (id, kind, fire_at, title, body, url, cancelled) on public.push_jobs to authenticated;
grant update (fire_at, title, body, url, cancelled) on public.push_jobs to authenticated;

-- ---------------------------------------------------------------- scheduling

-- Extensions for the scheduler. On Supabase both exist; elsewhere (tests)
-- they may not, and the rest of this file does not depend on them.
do $$
begin
  create extension if not exists pg_cron;
exception when others then
  raise notice 'pg_cron is not available here: %', sqlerrm;
end
$$;
do $$
begin
  create extension if not exists pg_net with schema extensions;
exception when others then
  raise notice 'pg_net is not available here: %', sqlerrm;
end
$$;

-- Called every 10 seconds by pg_cron. Costs one index lookup; only when a
-- job is due does it wake the push function.
create or replace function public.axolotl_push_tick()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  base text;
  secret text;
begin
  if not exists (select 1 from public.push_jobs where sent_at is null and not cancelled and fire_at <= now() + interval '5 seconds') then
    return;
  end if;
  select decrypted_secret into base from vault.decrypted_secrets where name = 'axolotl_push_url';
  select decrypted_secret into secret from vault.decrypted_secrets where name = 'axolotl_push_secret';
  if base is null or secret is null then
    return;
  end if;
  perform net.http_post(
    url := base || '/functions/v1/push/tick',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-axolotl-cron', secret),
    body := '{}'::jsonb,
    timeout_milliseconds := 15000
  );
end
$$;

-- Called every 15 minutes: the push function sends morning summaries and
-- evening checks to whichever devices are at their chosen time.
create or replace function public.axolotl_push_digest()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  base text;
  secret text;
begin
  if not exists (select 1 from public.devices where push_endpoint is not null and deleted_at is null) then
    return;
  end if;
  select decrypted_secret into base from vault.decrypted_secrets where name = 'axolotl_push_url';
  select decrypted_secret into secret from vault.decrypted_secrets where name = 'axolotl_push_secret';
  if base is null or secret is null then
    return;
  end if;
  perform net.http_post(
    url := base || '/functions/v1/push/digest',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-axolotl-cron', secret),
    body := '{}'::jsonb,
    timeout_milliseconds := 30000
  );
end
$$;

-- The push function asks this whether a request really came from the scheduler.
create or replace function public.axolotl_push_secret_ok(candidate text)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  return exists (select 1 from vault.decrypted_secrets where name = 'axolotl_push_secret' and decrypted_secret = candidate and length(candidate) >= 32);
end
$$;

-- One-time setup, run in the SQL Editor (SETUP.md Part 15). Stores the
-- function's address and a fresh random secret in Vault, and starts the
-- three scheduled jobs. Running it again replaces the secret and the jobs.
create or replace function public.axolotl_push_setup(project_url text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  base text := rtrim(trim(project_url), '/');
  sid uuid;
begin
  if base !~ '^https://[a-z0-9]{10,40}\.supabase\.co$' then
    raise exception 'Paste the Project URL from Project Settings → Data API, like https://abcdefghijklmnop.supabase.co';
  end if;

  for sid in select id from vault.secrets where name in ('axolotl_push_url', 'axolotl_push_secret') loop
    delete from vault.secrets where id = sid;
  end loop;
  perform vault.create_secret(base, 'axolotl_push_url', 'Axolotl: where the push function lives');
  perform vault.create_secret(encode(extensions.gen_random_bytes(32), 'hex'), 'axolotl_push_secret', 'Axolotl: proves a request came from the scheduler');

  perform cron.schedule('axolotl-push-timers', '10 seconds', 'select public.axolotl_push_tick()');
  perform cron.schedule('axolotl-push-digests', '*/15 * * * *', 'select public.axolotl_push_digest()');
  -- pg_cron logs every run; at one run every 10 seconds that is 8,640 rows a day. Keep two days.
  perform cron.schedule('axolotl-cron-cleanup', '17 3 * * *', $c$delete from cron.job_run_details where end_time < now() - interval '2 days'$c$);
  return 'Axolotl push is scheduled. Timers are checked every 10 seconds, summaries every 15 minutes.';
end
$$;

-- Only the SQL Editor (postgres) and the push function (service_role) may call these.
revoke execute on function public.axolotl_push_tick()            from public, anon, authenticated;
revoke execute on function public.axolotl_push_digest()          from public, anon, authenticated;
revoke execute on function public.axolotl_push_secret_ok(text)   from public, anon, authenticated;
revoke execute on function public.axolotl_push_setup(text)       from public, anon, authenticated;
do $$
begin
  grant execute on function public.axolotl_push_secret_ok(text) to service_role;
exception when undefined_object then
  raise notice 'no service_role here';
end
$$;
