-- Permanently purging a project.
--
-- Everything in Axolotl is retired with deleted_at rather than deleted, so
-- that other devices learn of the deletion and nothing is lost by accident.
-- A project created in error is the exception: Paul asked to be able to take
-- one away for good so its number is free again. Only projects and the
-- experiments under them can go; runs and run entries stay append-only,
-- because they are the lab book.

do $$
declare
  t text;
begin
  foreach t in array array['projects', 'experiments']
  loop
    execute format('drop policy if exists "%1$s: delete own" on public.%1$I', t);
    execute format(
      'create policy "%1$s: delete own" on public.%1$I for delete to authenticated
         using (owner = (select auth.uid()))', t);
    execute format('grant delete on public.%I to authenticated', t);
  end loop;
end
$$;
