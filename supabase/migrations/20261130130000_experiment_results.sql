-- An experiment's results and run settings (roadmap step 5-1, requests 19-20).
--
-- results   the write-up, in the same Markdown the notes editor writes, so it
--           exports to plain text for an eLN and prints with nothing to
--           convert.
-- settings  how this experiment is to be run: replicates, the samples, and
--           whether equipment bookings and reminders were put on the
--           calendar. It is one JSON document, because which settings apply
--           depends on what the chosen protocol contains, and that must not
--           need a migration every time a module type is added.
--
-- Safe to run more than once.

alter table public.experiments add column if not exists results  text  not null default '';
alter table public.experiments add column if not exists settings jsonb not null default '{}';
