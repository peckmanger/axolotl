-- Settings that belong to the person rather than to one device (step 9.1).
--
--   user_settings  one row per setting: a key ("working_hours") and its value
--                  as JSON. The phone and the computer both read it, so
--                  experiments, to-dos and culture care are planned with the
--                  same working hours on either.
--
-- Either device may write a setting. Rows are retired with deleted_at, never
-- removed. Safe to run more than once.

create table if not exists public.user_settings (
  id          uuid primary key,
  owner       uuid not null default auth.uid() references auth.users (id) on delete cascade,
  key         text not null check (char_length(key) between 1 and 60 and key ~ '^[a-z0-9_]+$'),
  value       jsonb not null default '{}' check (octet_length(value::text) <= 20000),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  deleted_at  timestamptz
);

drop trigger if exists user_settings_defaults on public.user_settings;
create trigger user_settings_defaults before insert or update on public.user_settings
  for each row execute function public.sync_row_defaults();

create index if not exists user_settings_sync_idx on public.user_settings (owner, updated_at);

-- ---------------------------------------------------------------- row level security

alter table public.user_settings enable row level security;
revoke all on public.user_settings from anon, authenticated;

drop policy if exists "user_settings: read own" on public.user_settings;
drop policy if exists "user_settings: insert own" on public.user_settings;
drop policy if exists "user_settings: update own" on public.user_settings;
drop policy if exists "user_settings: mfa required" on public.user_settings;

create policy "user_settings: read own" on public.user_settings for select to authenticated
  using (public.can_read(owner));
create policy "user_settings: insert own" on public.user_settings for insert to authenticated
  with check (owner = (select auth.uid()));
create policy "user_settings: update own" on public.user_settings for update to authenticated
  using (owner = (select auth.uid())) with check (owner = (select auth.uid()));
create policy "user_settings: mfa required" on public.user_settings as restrictive for all to authenticated
  using (public.is_aal2()) with check (public.is_aal2());

grant select, insert, update on public.user_settings to authenticated;
