-- Calendar and to-dos (roadmap step 5).
--
-- A recurring event stays one row plus a rule; a cancelled occurrence is an
-- exception date on that row, the way iCalendar does it, so the rule and its
-- exceptions can never drift apart. Dates the app shows are local days; the
-- row keeps an instant in starts_at as before.

alter table public.calendar_events add column if not exists experiment_ref uuid;
alter table public.calendar_events add column if not exists exdates date[] not null default '{}';
alter table public.calendar_events add column if not exists minutes integer;

alter table public.tasks add column if not exists experiment_ref uuid;
alter table public.tasks add column if not exists notes text;

create index if not exists calendar_events_day on public.calendar_events (owner, starts_at);
create index if not exists calendar_events_experiment on public.calendar_events (owner, experiment_ref);
create index if not exists tasks_due on public.tasks (owner, due);
