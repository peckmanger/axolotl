-- The protocol archive.
--
-- A protocol you no longer use goes to the archive instead of being deleted:
-- it leaves the library and the pickers, waits in Settings > Repositories,
-- and comes back with one click. Only from there can it be deleted for good.
--
-- archived_at  when it was archived; null = in the library. It is filing, not
--              content, so the lock on a locked version does not cover it
--              (protect_locked_protocol_version only guards name, modules,
--              version and lock).
--
-- Deleting for good removes the row. A version that a run started from cannot
-- go: runs.protocol_version_id points at it, so Postgres refuses, and the app
-- retires that version with deleted_at instead. The run keeps its own frozen
-- copy of the protocol either way.
--
-- Safe to run more than once.

alter table public.protocol_versions add column if not exists archived_at timestamptz;

drop policy if exists "protocol_versions: delete own" on public.protocol_versions;
create policy "protocol_versions: delete own" on public.protocol_versions for delete to authenticated
  using (owner = (select auth.uid()));
grant delete on public.protocol_versions to authenticated;
