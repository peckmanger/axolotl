-- A tiny function for the keep-alive to call.
--
-- Supabase pauses a Free Plan project after about a week with too little
-- database activity. A scheduled GitHub Action calls this a few times a week,
-- which is a real query against the database, so the project stays awake.
--
-- It takes nothing, returns the server's clock, reads no table and is the
-- only thing the anonymous role may execute. `stable` keeps it out of any
-- write path.

create or replace function public.ping()
returns timestamptz
language sql
stable
security invoker
set search_path = ''
as $$ select now() $$;

revoke all on function public.ping() from public;
grant execute on function public.ping() to anon, authenticated;

comment on function public.ping() is
  'Keep-alive only: returns the server time so a scheduled job can keep a Free Plan project from pausing.';
