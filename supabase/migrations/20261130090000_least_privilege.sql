-- Least privilege for functions, and for anything added later.
--
-- 1. Nobody calls the trigger functions or the RLS helpers directly. Postgres
--    lets everyone (PUBLIC) execute a new function by default, and Supabase
--    also grants anon; take that away. Signed-in users keep the two helpers,
--    because their own RLS policies call them. Triggers still fire: Postgres
--    checks EXECUTE when a trigger is created, not when it runs.
-- 2. From now on, a table or function created in public is NOT reachable
--    through the API until a migration grants it on purpose. Every Axolotl
--    migration already revokes and grants explicitly, so nothing changes for
--    the existing tables; this only closes the door for future ones.
--
-- Safe to run more than once.

revoke execute on function public.handle_new_user()                 from public, anon, authenticated;
revoke execute on function public.sync_row_defaults()               from public, anon, authenticated;
revoke execute on function public.protect_locked_protocol_version() from public, anon, authenticated;
revoke execute on function public.protect_run_snapshot()            from public, anon, authenticated;

revoke execute on function public.is_aal2()        from public, anon;
revoke execute on function public.can_read(uuid)   from public, anon;
grant  execute on function public.is_aal2()        to authenticated;
grant  execute on function public.can_read(uuid)   to authenticated;

alter default privileges in schema public revoke all on tables    from anon, authenticated;
alter default privileges in schema public revoke all on sequences from anon, authenticated;
alter default privileges in schema public revoke execute on functions from anon, authenticated;
-- Postgres's own "everyone may execute" default is global, so it is removed globally.
alter default privileges revoke execute on functions from public;
