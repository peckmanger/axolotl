-- Backup and security (V2.30.0): how much of the cloud you are using.
--
--   storage_usage()  one row per table: how many rows you own and roughly how
--                    many bytes they take. Settings shows it against your
--                    share of the plan's allowance, so a database filling up
--                    is visible before it is a problem.
--
-- It is security invoker, so row level security still applies and the
-- function can only ever count your own rows: there is no way to ask it about
-- somebody else's.
--
-- pg_column_size is the on-disk size of the row's own data, which is the
-- honest answer for "what am I using"; indexes and the write-ahead log are on
-- top of it, so Settings calls the number approximate.
-- Safe to run more than once.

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
