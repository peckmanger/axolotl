-- Culture tracker (roadmap step 7).
--
--   culture_lines  one row per parasite line in culture: where it came from,
--                  when it was thawed, how often it gets blood and medium,
--                  and the blood and medium batches in use with their expiry.
--   culture_log    what happened to a line: counts (parasitaemia), splits,
--                  fresh blood, medium changes, notes.
--
-- Days in culture, the growth curve, the next blood and medium change and
-- the expiry warnings are all worked out from these two tables, in the app
-- and in the push function alike (supabase/functions/_shared/schedule.ts).
--
-- Both are written at the bench, so the phone may write them. Rows are
-- retired with deleted_at, never removed. Safe to run more than once.

create table if not exists public.culture_lines (
  id                   uuid primary key,
  owner                uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name                 text not null check (char_length(name) between 1 and 120),
  organism             text,
  strain               text,
  source               text,
  thawed_on            date,
  project_id           uuid,
  protocol_template_id uuid,
  blood_every_days     numeric check (blood_every_days is null or blood_every_days between 0 and 365),
  medium_every_days    numeric check (medium_every_days is null or medium_every_days between 0 and 365),
  blood_lot            text,
  blood_expires_on     date,
  medium_lot           text,
  medium_expires_on    date,
  haematocrit          numeric check (haematocrit is null or haematocrit between 0 and 100),
  volume_ml            numeric check (volume_ml is null or volume_ml >= 0),
  target_parasitaemia  numeric check (target_parasitaemia is null or target_parasitaemia between 0 and 100),
  status               text not null default 'active' check (status in ('active', 'frozen', 'ended')),
  ended_on             date,
  notes                text,
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now(),
  deleted_at           timestamptz,
  -- So a log entry can be tied to a line of the SAME owner (see below).
  unique (id, owner)
);

create table if not exists public.culture_log (
  id            uuid primary key,
  owner         uuid not null default auth.uid() references auth.users (id) on delete cascade,
  line_id       uuid not null,
  at            timestamptz not null,
  kind          text not null check (kind in ('count', 'split', 'blood', 'medium', 'note')),
  parasitaemia  numeric check (parasitaemia is null or parasitaemia between 0 and 100),
  stage         text,
  -- A split: how many-fold the culture was diluted, and the volumes used.
  split_factor  numeric check (split_factor is null or split_factor >= 1),
  carried_ml    numeric,
  total_ml      numeric,
  lot           text,
  note          text,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  deleted_at    timestamptz
);

drop trigger if exists culture_lines_defaults on public.culture_lines;
create trigger culture_lines_defaults before insert or update on public.culture_lines
  for each row execute function public.sync_row_defaults();
drop trigger if exists culture_log_defaults on public.culture_log;
create trigger culture_log_defaults before insert or update on public.culture_log
  for each row execute function public.sync_row_defaults();

-- A log entry points at a line of the same owner, enforced by the key
-- itself: nobody can attach an entry to someone else's line, even though
-- they cannot read it, and so nothing of theirs can reach another user's
-- growth curve or morning summary.
do $$
begin
  alter table public.culture_log
    add constraint culture_log_line_fkey foreign key (line_id, owner) references public.culture_lines (id, owner);
exception when duplicate_object then
  null;
end
$$;

create index if not exists culture_lines_sync_idx on public.culture_lines (owner, updated_at);
create index if not exists culture_log_sync_idx   on public.culture_log (owner, updated_at);
create index if not exists culture_log_line       on public.culture_log (line_id, at);

do $$
declare
  t text;
begin
  foreach t in array array['culture_lines', 'culture_log']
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
