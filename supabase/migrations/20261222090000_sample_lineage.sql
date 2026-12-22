-- Samples out of a run (V2.14.0), concentrations (V2.15.0) and lineage
-- (V2.16.0).
--
--   samples gains      where it came from (which run, which step, and what
--                      the protocol called it — "Tube 3"), what it measured
--                      (ng/µL and A260/280), and where it sits in a family
--                      (its parent, how many times it has been thawed, and a
--                      note for anyone else who wants to use it).
--   sample_events      the history shown on a sample's page: made, moved,
--                      measured, split, taken out, put back, used, retired.
--                      Append-only — a history that can be rewritten is not
--                      a history.
--   run_entries.kind   gains 'outputs': what a run decided to keep when it
--                      finished, so the ones you did not keep are still
--                      recorded inside the experiment as intermediates.
--
-- Written from the phone as well: a tube is measured, split and thawed at
-- the bench. Safe to run more than once.

alter table public.samples
  add column if not exists from_run    uuid,
  add column if not exists from_step   text,
  add column if not exists made_as     text,
  add column if not exists plasmid_id  uuid,
  add column if not exists conc_ng_ul  numeric(14, 4),
  add column if not exists a260_280    numeric(6, 3),
  add column if not exists measured_on date,
  add column if not exists parent_id   uuid,
  add column if not exists thaw_count  integer not null default 0,
  add column if not exists access_note text;

alter table public.samples drop constraint if exists samples_thaw_count_check;
alter table public.samples add constraint samples_thaw_count_check
  check (thaw_count between 0 and 10000);

alter table public.samples drop constraint if exists samples_conc_check;
alter table public.samples add constraint samples_conc_check
  check (conc_ng_ul is null or conc_ng_ul >= 0);

do $$
begin
  alter table public.samples add constraint samples_id_owner_unique unique (id, owner);
exception when duplicate_table or duplicate_object then
  null;
end
$$;

-- A parent is another sample of the same owner, and never the sample itself.
alter table public.samples drop constraint if exists samples_parent_fk;
alter table public.samples add constraint samples_parent_fk
  foreign key (parent_id, owner) references public.samples (id, owner) on delete set null;

alter table public.samples drop constraint if exists samples_parent_not_self;
alter table public.samples add constraint samples_parent_not_self
  check (parent_id is null or parent_id <> id);

create table if not exists public.sample_events (
  id              uuid primary key,
  owner           uuid not null default auth.uid() references auth.users (id) on delete cascade,
  sample_id       uuid not null,
  kind            text not null
                  check (kind in ('made', 'moved', 'measured', 'split', 'out', 'back', 'used', 'retired', 'note')),
  -- One line, already written out: "Put in F3 · gDNA · B4".
  text            text not null check (char_length(text) between 1 and 400),
  -- Where it happened, when it happened somewhere.
  run_ref         uuid,
  experiment_ref  uuid,
  at              timestamptz not null default now(),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);

alter table public.sample_events drop constraint if exists sample_events_sample_fk;
alter table public.sample_events add constraint sample_events_sample_fk
  foreign key (sample_id, owner) references public.samples (id, owner) on delete cascade;

create index if not exists sample_events_sync_idx on public.sample_events (owner, updated_at);
create index if not exists sample_events_sample   on public.sample_events (sample_id, at);
create index if not exists samples_parent         on public.samples (parent_id);
create index if not exists samples_plasmid        on public.samples (plasmid_id);
create index if not exists samples_from_run       on public.samples (from_run);

-- What a run kept, and what it did not, is a run entry like any other.
alter table public.run_entries drop constraint if exists run_entries_kind_check;
alter table public.run_entries add constraint run_entries_kind_check
  check (kind in ('step_done', 'step_undone', 'note', 'deviation', 'timer', 'value', 'outputs'));

alter table public.sample_events enable row level security;
revoke all on public.sample_events from anon, authenticated;
drop policy if exists "sample_events: read own" on public.sample_events;
drop policy if exists "sample_events: insert own" on public.sample_events;
drop policy if exists "sample_events: mfa required" on public.sample_events;
create policy "sample_events: read own" on public.sample_events for select to authenticated
  using (public.can_read(owner));
create policy "sample_events: insert own" on public.sample_events for insert to authenticated
  with check (owner = (select auth.uid()));
create policy "sample_events: mfa required" on public.sample_events as restrictive for all to authenticated
  using (public.is_aal2()) with check (public.is_aal2());
grant select, insert on public.sample_events to authenticated;
