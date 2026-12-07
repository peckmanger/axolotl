-- The plasmid editor and the primer repository (step 9.1).
--
-- Plasmids and primers gain an archive: a row is archived first, hidden from
-- the repository and every picker, and only then deleted for good from
-- Settings → Repositories. Primers gain the things a primer actually has:
-- what it was ordered for, the modification on its ends, the vendor and
-- order number, the stock it was resuspended to, where in the freezer it
-- sits, and when it was ordered and arrived.
--
-- Nothing is dropped and nothing is rewritten, so this is safe to run more
-- than once, and an older build of the app keeps working against it.

alter table public.plasmids add column if not exists archived_at timestamptz;

alter table public.primers add column if not exists archived_at  timestamptz;
alter table public.primers add column if not exists purpose      text;
alter table public.primers add column if not exists modification text;
alter table public.primers add column if not exists vendor       text;
alter table public.primers add column if not exists order_ref    text;
alter table public.primers add column if not exists stock_um     numeric;
alter table public.primers add column if not exists location     text;
alter table public.primers add column if not exists ordered_at   date;
alter table public.primers add column if not exists arrived_at   date;

-- What a primer was made for. Checked here so a typo cannot reach the row,
-- and left nullable because an old primer may simply not say.
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'primers_purpose_check') then
    alter table public.primers
      add constraint primers_purpose_check
      check (purpose is null or purpose in ('pcr', 'cloning', 'sequencing', 'qpcr', 'mutagenesis', 'genotyping', 'other'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'primers_stock_um_check') then
    alter table public.primers
      add constraint primers_stock_um_check
      check (stock_um is null or stock_um between 0 and 10000);
  end if;
end
$$;

-- The repository lists what is neither archived nor deleted, so that is the
-- index the phone and the Mac both read through.
create index if not exists plasmids_live_idx on public.plasmids (owner, archived_at) where deleted_at is null;
create index if not exists primers_live_idx  on public.primers  (owner, archived_at) where deleted_at is null;
