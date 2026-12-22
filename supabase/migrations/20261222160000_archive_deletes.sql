-- The Archive screen (V2.29.0): "delete for good".
--
-- Until now only a few tables could have a row removed (to-dos, calendar
-- entries, notes, cultures, attachments, closed runs, protocol versions,
-- projects and experiments through a purge). Everything else could only be
-- hidden, so "delete for good" in the archive quietly left the row on the
-- server for ever.
--
-- This grants an owner the right to remove their own rows from the repository
-- tables as well. Two tables are deliberately left out:
--
--   sample_events  a tube's history. A history that can be rewritten is not
--                  one, so it is append-only, like run entries.
--   run_entries    the lab book, which already has its own rule (a run must
--                  be closed first).
--   user_settings  settings are retired, never removed: a deleted setting row
--                  would come back from another device as a new one.
--
-- Safe to run more than once.

do $$
declare
  t text;
begin
  foreach t in array array['recipes', 'reagents', 'reagent_lots', 'plasmids', 'primers', 'instruments',
                           'storage_units', 'sample_boxes', 'samples']
  loop
    execute format('drop policy if exists "%1$s: delete own" on public.%1$I', t);
    execute format(
      'create policy "%1$s: delete own" on public.%1$I for delete to authenticated
         using (owner = (select auth.uid()))', t);
    execute format('grant delete on public.%I to authenticated', t);
  end loop;
end
$$;
