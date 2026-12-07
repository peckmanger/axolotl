-- Step 9.1: a slimmer cloud, and signed experiments.
--
-- 1. Offloading. The Mac folder keeps everything; the cloud only needs what
--    the phone uses day to day. The Mac takes quiet things out of the cloud
--    (a project untouched for two months with what belongs to it, to-dos done
--    long ago, past calendar entries, ended cultures, old deletions) once it
--    has checked that the folder holds them, and sends them again the moment
--    they are touched. The project row stays, with offloaded_at set, so the
--    phone can say where its experiments went. Removing a row from the cloud
--    needs a delete permission on those tables; runs and their entries can
--    only go once the run is closed, so a run in progress is never touched.
--    Attachments no longer sync at all: their rows are removed by the Mac
--    once it has checked the folder holds each file.
--
-- 2. Signing. A signed experiment is never changed quietly again. Every
--    field stays as it was signed; the only change allowed is a correction
--    appended at the end of `corrections`, with its time, author and reason.
--    Earlier corrections cannot be edited or removed, and the signature
--    cannot be taken off.
--
-- Safe to run more than once.

-- ---------------------------------------------------------------- columns

alter table public.projects    add column if not exists offloaded_at timestamptz;

alter table public.experiments add column if not exists signed_at   timestamptz;
alter table public.experiments add column if not exists signed_by   text;
alter table public.experiments add column if not exists corrections jsonb not null default '[]';

-- ---------------------------------------------------------------- signed experiments

create or replace function public.protect_signed_experiment()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  n_old int;
  c jsonb;
begin
  if old.signed_at is null then
    return new;
  end if;

  -- Everything but the corrections (and the server's own columns) must stay.
  -- jsonb_strip_nulls: a field sent as null is the same as one not sent.
  if jsonb_strip_nulls(to_jsonb(new) - 'corrections' - 'updated_at' - 'created_at' - 'owner')
     is distinct from
     jsonb_strip_nulls(to_jsonb(old) - 'corrections' - 'updated_at' - 'created_at' - 'owner') then
    raise exception 'experiment % is signed and cannot be changed; add a correction instead', old.id
      using errcode = 'check_violation';
  end if;

  if jsonb_typeof(new.corrections) is distinct from 'array' then
    raise exception 'corrections must be a list' using errcode = 'check_violation';
  end if;

  -- Corrections are only ever added at the end.
  n_old := jsonb_array_length(old.corrections);
  if jsonb_array_length(new.corrections) < n_old
     or (select coalesce(jsonb_agg(e order by i), '[]'::jsonb)
           from jsonb_array_elements(new.corrections) with ordinality as t(e, i)
          where i <= n_old) is distinct from old.corrections then
    raise exception 'corrections to signed experiment % can only be added', old.id
      using errcode = 'check_violation';
  end if;

  -- And each new one says when, who and why.
  for c in select e from jsonb_array_elements(new.corrections) with ordinality as t(e, i) where i > n_old loop
    if coalesce(btrim(c ->> 'at'), '') = '' or coalesce(btrim(c ->> 'author'), '') = ''
       or coalesce(btrim(c ->> 'reason'), '') = '' or coalesce(btrim(c ->> 'text'), '') = '' then
      raise exception 'a correction needs a time, an author, a reason and the text'
        using errcode = 'check_violation';
    end if;
  end loop;

  return new;
end
$$;

revoke execute on function public.protect_signed_experiment() from public, anon, authenticated;

drop trigger if exists experiments_signed on public.experiments;
create trigger experiments_signed before update on public.experiments
  for each row execute function public.protect_signed_experiment();

-- ---------------------------------------------------------------- removing from the cloud

do $$
declare
  t text;
begin
  foreach t in array array['tasks', 'calendar_events', 'notes', 'culture_lines', 'culture_log', 'attachments']
  loop
    execute format('drop policy if exists "%1$s: delete own" on public.%1$I', t);
    execute format(
      'create policy "%1$s: delete own" on public.%1$I for delete to authenticated
         using (owner = (select auth.uid()))', t);
    execute format('grant delete on public.%I to authenticated', t);
  end loop;
end
$$;

-- A run, and its entries, only once the run is closed.
drop policy if exists "runs: delete own closed" on public.runs;
create policy "runs: delete own closed" on public.runs for delete to authenticated
  using (owner = (select auth.uid()) and status in ('finished', 'abandoned'));
grant delete on public.runs to authenticated;

drop policy if exists "run_entries: delete own closed" on public.run_entries;
create policy "run_entries: delete own closed" on public.run_entries for delete to authenticated
  using (
    owner = (select auth.uid())
    and exists (select 1 from public.runs r where r.id = run_id and r.status in ('finished', 'abandoned'))
  );
grant delete on public.run_entries to authenticated;
