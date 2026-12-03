-- Culture care (Paul's culture list, 2 Dec 2026).
--
--   max_parasitaemia  the count a line must never pass. With the growth rate
--                     it gives the latest time to split, and the calendar
--                     reminder three hours before.
--   lab_item_no       when a line is frozen down: its item number in the
--                     lab's own inventory, so the vial can be found again.
--
-- The week's care (split, blood, medium) is worked out from the line and its
-- log, so it needs no table. Linking cultures to an experiment lives in the
-- experiment's settings, which are JSON already. Safe to run more than once.

alter table public.culture_lines add column if not exists max_parasitaemia numeric;
alter table public.culture_lines add column if not exists lab_item_no text;

do $$
begin
  alter table public.culture_lines
    add constraint culture_lines_max_parasitaemia_check check (max_parasitaemia is null or max_parasitaemia between 0 and 100);
exception when duplicate_object then
  null;
end
$$;

do $$
begin
  alter table public.culture_lines
    add constraint culture_lines_lab_item_no_check check (lab_item_no is null or char_length(lab_item_no) <= 120);
exception when duplicate_object then
  null;
end
$$;
