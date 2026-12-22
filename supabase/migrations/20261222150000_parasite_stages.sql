-- Parasite stages (V2.28.0): a culture belongs to a parasite line, and the
-- line's cycle length and stage durations say which stage the culture is in
-- now.
--
--   culture_lines.parasite_line  which line in Settings this culture is, so
--                                its cycle and stages are known.
--
-- The lines themselves are not a table: they are one row of user_settings
-- (key 'parasite_lines'), because they are a handful of settings read whole
-- by both devices, exactly like the working hours. The stage observed at a
-- count already has a home in culture_log.stage.
-- Safe to run more than once.

alter table public.culture_lines add column if not exists parasite_line text;

comment on column public.culture_lines.parasite_line is
  'The parasite line in Settings (user_settings key parasite_lines) whose cycle and stages this culture follows.';
