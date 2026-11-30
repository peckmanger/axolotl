-- Attachments on an experiment (roadmap step 5-1, request 19C).
--
-- Only the record is here. The file itself lives in the Mac folder, under
-- attachments/files, named with the experiment's code, the date and a number
-- that counts up within that experiment. The phone therefore knows what
-- exists without carrying megabytes of blots around, and shows a placeholder.
--
-- marks  annotations kept beside the image rather than drawn into it: lanes,
--        bands and ladder heights on a blot or gel, counts and regions on a
--        plate. Positions are fractions of the image, so they survive any
--        scaling, and the original file is never altered.
--
-- Safe to run more than once.

create table if not exists public.attachments (
  id             uuid primary key,
  owner          uuid not null default auth.uid() references auth.users (id) on delete cascade,
  experiment_ref uuid not null,
  project_id     uuid,
  file_name      text not null,
  original_name  text not null default '',
  mime           text not null default '',
  bytes          bigint not null default 0,
  kind           text not null default 'file' check (kind in ('blot', 'gel', 'plate', 'image', 'file')),
  caption        text,
  marks          jsonb not null default '[]',
  added_at       timestamptz not null default now(),
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  deleted_at     timestamptz
);

drop trigger if exists attachments_defaults on public.attachments;
create trigger attachments_defaults before insert or update on public.attachments
  for each row execute function public.sync_row_defaults();

create index if not exists attachments_sync_idx   on public.attachments (owner, updated_at);
create index if not exists attachments_experiment on public.attachments (owner, experiment_ref);

-- ---------------------------------------------------------------- row level security

alter table public.attachments enable row level security;
revoke all on public.attachments from anon, authenticated;

drop policy if exists "attachments: read own"     on public.attachments;
drop policy if exists "attachments: insert own"   on public.attachments;
drop policy if exists "attachments: update own"   on public.attachments;
drop policy if exists "attachments: mfa required" on public.attachments;

create policy "attachments: read own" on public.attachments for select to authenticated
  using (public.can_read(owner));
create policy "attachments: insert own" on public.attachments for insert to authenticated
  with check (owner = (select auth.uid()));
create policy "attachments: update own" on public.attachments for update to authenticated
  using (owner = (select auth.uid())) with check (owner = (select auth.uid()));
create policy "attachments: mfa required" on public.attachments as restrictive for all to authenticated
  using (public.is_aal2()) with check (public.is_aal2());

grant select, insert, update on public.attachments to authenticated;
