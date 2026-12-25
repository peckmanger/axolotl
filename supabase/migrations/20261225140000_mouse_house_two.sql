-- Mouse House, second part (V2.M2.0): a mouse in a study.
--
--   mice (new columns)  what a mouse is in a study for: its group, the day it
--                       was infected, what with, the cell line behind it,
--                       whether that came from a transfection, and the two
--                       numbers that can differ per mouse (the endpoint it
--                       must not pass and how often it is bled).
--   mouse_readings      what was measured: a parasitaemia count off a smear,
--                       a tail bleed, a weight. Append-only.
--   mouse_discards      the discard log. Append-only, and a correction is a
--                       new line pointing at the one it corrects, so the
--                       record of what was done to an animal is never
--                       rewritten.
--
-- Both new tables are granted select and insert only: no update, no delete,
-- for the same reason the history is. Written from the phone as well, because
-- counts and bleeds happen in the animal room.
--
-- Safe to run more than once.

alter table public.mice add column if not exists study_group        text;
alter table public.mice add column if not exists infected_on        date;
alter table public.mice add column if not exists infecting_parasite text;
alter table public.mice add column if not exists cell_line          text;
alter table public.mice add column if not exists transfected        boolean not null default false;
alter table public.mice add column if not exists endpoint_percent   numeric;
alter table public.mice add column if not exists bleed_every_days   integer;

alter table public.mice drop constraint if exists mice_endpoint_range;
alter table public.mice add constraint mice_endpoint_range
  check (endpoint_percent is null or (endpoint_percent > 0 and endpoint_percent <= 100));
alter table public.mice drop constraint if exists mice_bleed_range;
alter table public.mice add constraint mice_bleed_range
  check (bleed_every_days is null or bleed_every_days between 1 and 365);

create table if not exists public.mouse_readings (
  id              uuid primary key,
  owner           uuid not null default auth.uid() references auth.users (id) on delete cascade,
  mouse_id        uuid not null,
  kind            text not null check (kind in ('parasitaemia', 'bleed', 'weight', 'note')),
  -- Per cent of red cells infected, as read off the smear.
  parasitaemia    numeric check (parasitaemia is null or (parasitaemia >= 0 and parasitaemia <= 100)),
  stage           text,
  -- A tail bleed: how much was taken, in microlitres.
  volume_ul       numeric check (volume_ul is null or (volume_ul >= 0 and volume_ul <= 1000)),
  weight_g        numeric check (weight_g is null or (weight_g > 0 and weight_g <= 200)),
  note            text,
  experiment_ref  uuid,
  at              timestamptz not null default now(),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);

create table if not exists public.mouse_discards (
  id            uuid primary key,
  owner         uuid not null default auth.uid() references auth.users (id) on delete cascade,
  mouse_id      uuid not null,
  at            timestamptz not null default now(),
  -- The day it happened, which can be earlier than the day it was written down.
  happened_on   date not null,
  reason        text not null check (char_length(reason) between 1 and 400),
  method        text not null check (char_length(method) between 1 and 200),
  -- Who carried it out and who authorised it: the licence or protocol number
  -- goes in approval_ref.
  carried_out_by text,
  approval_ref   text,
  witness        text,
  -- Where the carcass went.
  carcass        text,
  notes          text,
  -- A correction is a new line that names the line it corrects.
  corrects       uuid,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

-- No cascade: a mouse that has been measured or discarded cannot be removed
-- from the database.
alter table public.mouse_readings drop constraint if exists mouse_readings_mouse_fk;
alter table public.mouse_readings add constraint mouse_readings_mouse_fk
  foreign key (mouse_id, owner) references public.mice (id, owner);
alter table public.mouse_discards drop constraint if exists mouse_discards_mouse_fk;
alter table public.mouse_discards add constraint mouse_discards_mouse_fk
  foreign key (mouse_id, owner) references public.mice (id, owner);

create index if not exists mouse_readings_sync_idx on public.mouse_readings (owner, updated_at);
create index if not exists mouse_readings_mouse    on public.mouse_readings (mouse_id, at);
create index if not exists mouse_discards_sync_idx on public.mouse_discards (owner, updated_at);
create index if not exists mouse_discards_mouse    on public.mouse_discards (mouse_id, at);

do $$
declare
  t text;
begin
  foreach t in array array['mouse_readings', 'mouse_discards']
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('drop policy if exists "%1$s: read own" on public.%1$I', t);
    execute format('drop policy if exists "%1$s: insert own" on public.%1$I', t);
    execute format('drop policy if exists "%1$s: mfa required" on public.%1$I', t);
    execute format('create policy "%1$s: read own" on public.%1$I for select to authenticated
                      using (public.can_read(owner))', t);
    execute format('create policy "%1$s: insert own" on public.%1$I for insert to authenticated
                      with check (owner = (select auth.uid()))', t);
    execute format('create policy "%1$s: mfa required" on public.%1$I as restrictive for all to authenticated
                      using (public.is_aal2()) with check (public.is_aal2())', t);
    execute format('grant select, insert on public.%I to authenticated', t);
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
                           'mouse_cages', 'mice', 'mouse_events', 'mouse_readings', 'mouse_discards',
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
