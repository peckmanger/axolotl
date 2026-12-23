-- Working together (V2.35.0).
--
--   run_entries   somebody you share an experiment with can tick steps, write
--                 notes and log values in its runs. Each such entry carries
--                 their name, written by the server. The run stays its owner's.
--   witnesses     asking a second person to sign a signed experiment
--   handover      an admin gives what a deactivated person owned to somebody
--
-- Safe to run more than once. Needs 20261223180000_sharing.sql first.

-- ---------------------------------------------------------------- tables

create table if not exists public.witnesses (
  id            uuid primary key default gen_random_uuid(),
  -- No foreign keys to the experiment: the signature outlives its row, which
  -- leaves the cloud when the project goes quiet and comes back later.
  experiment_id uuid not null,
  owner         uuid not null references auth.users (id) on delete cascade,
  witness       uuid references auth.users (id) on delete set null,
  title         text not null check (char_length(title) between 1 and 200),
  state         text not null default 'asked' check (state in ('asked', 'signed', 'declined', 'withdrawn')),
  -- The witness's name as it was when they signed.
  name          text,
  asked_at      timestamptz not null default now(),
  answered_at   timestamptz
);
create unique index if not exists witnesses_once on public.witnesses (experiment_id, witness) where state in ('asked', 'signed');
create index if not exists witnesses_witness on public.witnesses (witness, state);
create index if not exists witnesses_owner on public.witnesses (owner);

alter table public.witnesses enable row level security;
revoke all on public.witnesses from anon, authenticated;
grant select, insert, update, delete on public.witnesses to service_role;

-- Who signed as a witness, on the experiment itself, so it is in the owner's
-- folder and exports. Only ever filled in from the table above.
alter table public.experiments add column if not exists witnesses jsonb not null default '[]';
-- Whose project this was before it was handed over.
alter table public.projects add column if not exists handed_from text;

-- ---------------------------------------------------------------- several people in one run

/*
 * An entry in somebody else's run belongs to that run's owner, and says who
 * made it. Whether you may add one at all is the policies' business, below.
 * A run that is closed still takes what was written before it was closed: a
 * phone in the cold room may only get to send it afterwards.
 *
 * An entry the owner sends keeps the name it has, because their folder sends
 * a colleague's entries back when a project returns to the cloud.
 */
create or replace function public.joined_entry()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
  me uuid := auth.uid();
  r  record;
begin
  if me is null or new.run_id <> all (public.share_set('runs', false)) then return new; end if;
  select x.owner, x.status, x.finished_at, x.experiment_ref into r from public.runs x where x.id = new.run_id;
  if r.owner = me then return new; end if;
  if r.status in ('finished', 'abandoned') and new.recorded_at > coalesce(r.finished_at, '-infinity') then
    raise exception 'this run is closed' using errcode = 'check_violation';
  end if;
  if exists (select 1 from public.experiments e where e.id::text = r.experiment_ref and e.signed_at is not null) then
    raise exception 'this experiment is signed' using errcode = 'check_violation';
  end if;
  new.owner := r.owner;
  new.body := coalesce(new.body, '{}') || jsonb_build_object('by', me, 'by_name', coalesce((select nullif(btrim(display_name), '') from public.profiles where id = me), 'No name'));
  return new;
end
$$;
drop trigger if exists run_entries_joined on public.run_entries;
create trigger run_entries_joined before insert on public.run_entries for each row execute function public.joined_entry();

drop policy if exists "run_entries: own run" on public.run_entries;
create policy "run_entries: own run" on public.run_entries as restrictive for insert to authenticated
  with check (exists (select 1 from public.runs r where r.id = run_id and r.owner = (select auth.uid()))
    or run_id = any ((select public.shared_asked('runs', false))::uuid[]));
drop policy if exists "run_entries: insert shared" on public.run_entries;
create policy "run_entries: insert shared" on public.run_entries for insert to authenticated
  with check (run_id = any ((select public.shared_asked('runs', false))::uuid[]));

-- ---------------------------------------------------------------- witnesses

/* The experiment's own list always says what the table says, whatever is sent. */
create or replace function public.experiment_witnesses()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  new.witnesses := coalesce((
    select jsonb_agg(jsonb_build_object('id', w.id, 'name', w.name, 'at', w.answered_at) order by w.answered_at)
    from public.witnesses w where w.experiment_id = new.id and w.state = 'signed'), '[]');
  return new;
end
$$;
-- After the trigger that settles whose the experiment is: these go by name.
drop trigger if exists experiments_witnesses on public.experiments;
create trigger experiments_witnesses before insert or update on public.experiments for each row execute function public.experiment_witnesses();

/* As before, without the witnesses, who sign after the owner has. */
create or replace function public.protect_signed_experiment()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  n_old int;
  c jsonb;
begin
  if old.signed_at is null then
    return new;
  end if;

  -- Everything but the corrections (and the server's own columns) must stay.
  -- jsonb_strip_nulls: a field sent as null is the same as one not sent.
  if jsonb_strip_nulls(to_jsonb(new) - 'corrections' - 'updated_at' - 'created_at' - 'owner' - 'added_by' - 'changed_by' - 'witnesses')
     is distinct from
     jsonb_strip_nulls(to_jsonb(old) - 'corrections' - 'updated_at' - 'created_at' - 'owner' - 'added_by' - 'changed_by' - 'witnesses') then
    raise exception 'experiment % is signed and cannot be changed; add a correction instead', old.id
      using errcode = 'check_violation';
  end if;

  if jsonb_typeof(new.corrections) is distinct from 'array' then
    raise exception 'corrections must be a list' using errcode = 'check_violation';
  end if;

  -- Corrections are only ever added at the end.
  n_old := jsonb_array_length(old.corrections);
  if jsonb_array_length(new.corrections) < n_old
     or (select coalesce(jsonb_agg(e order by i), '[]'::jsonb)
           from jsonb_array_elements(new.corrections) with ordinality as t(e, i)
          where i <= n_old) is distinct from old.corrections then
    raise exception 'corrections to signed experiment % can only be added', old.id
      using errcode = 'check_violation';
  end if;

  -- And each new one says when, who and why.
  for c in select e from jsonb_array_elements(new.corrections) with ordinality as t(e, i) where i > n_old loop
    if coalesce(btrim(c ->> 'at'), '') = '' or coalesce(btrim(c ->> 'author'), '') = ''
       or coalesce(btrim(c ->> 'reason'), '') = '' or coalesce(btrim(c ->> 'text'), '') = '' then
      raise exception 'a correction needs a time, an author, a reason and the text'
        using errcode = 'check_violation';
    end if;
  end loop;

  return new;
end
$$;

/* Until the end of the transaction, what happens is the server's doing: the
   rules for people do not apply, and nobody is noted as having changed it. */
create or replace function public.as_server()
returns void language sql set search_path = ''
as $$
  select set_config('request.jwt.claims', '', true), set_config('request.jwt.claim.sub', '', true);
$$;

/* Asks somebody to witness an experiment you have signed. */
create or replace function public.witness_ask(p_experiment uuid, p_to uuid, p_title text)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  me uuid := auth.uid();
begin
  perform public.require_mfa();
  if not exists (select 1 from public.experiments where id = p_experiment and owner = me and signed_at is not null and deleted_at is null) then
    raise exception 'sign the experiment first' using errcode = 'check_violation';
  end if;
  if p_to = me or not exists (select 1 from public.profiles where id = p_to and deactivated_at is null)
     or exists (select 1 from public.profiles where id = me and deactivated_at is not null) then
    raise exception 'this person cannot be a witness' using errcode = 'check_violation';
  end if;
  insert into public.witnesses (experiment_id, owner, witness, title)
    values (p_experiment, me, p_to, left(coalesce(nullif(btrim(p_title), ''), 'Untitled'), 200))
    on conflict do nothing;
end
$$;

/* What the witness reads before signing: the experiment, its runs with every
   entry, and the project's name. Only for the person asked. */
create or replace function public.witness_record(p_id uuid)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare
  w public.witnesses;
begin
  perform public.require_mfa();
  select * into w from public.witnesses where id = p_id and witness = auth.uid() and state = 'asked';
  if not found or exists (select 1 from public.profiles where id = auth.uid() and deactivated_at is not null) then return null; end if;
  return (
    select jsonb_build_object(
      'experiment', to_jsonb(x),
      'project', (select jsonb_build_object('id', p.id, 'code', p.code, 'name', p.name) from public.projects p where p.id = x.project_id and p.owner = x.owner),
      'runs', coalesce((select jsonb_agg(to_jsonb(r) order by r.started_at) from public.runs r where r.experiment_ref = x.id::text and r.owner = x.owner and r.deleted_at is null), '[]'),
      'entries', coalesce((select jsonb_agg(to_jsonb(e) order by e.recorded_at) from public.run_entries e join public.runs r on r.id = e.run_id
                           where r.experiment_ref = x.id::text and r.owner = x.owner and r.deleted_at is null), '[]'))
    from public.experiments x where x.id = w.experiment_id and x.owner = w.owner and x.signed_at is not null);
end
$$;

/* Signs as a witness, or says no. */
create or replace function public.witness_answer(p_id uuid, p_sign boolean)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  me uuid := auth.uid();
  w  public.witnesses;
begin
  perform public.require_mfa();
  if exists (select 1 from public.profiles where id = me and deactivated_at is not null) then
    raise exception 'this account is deactivated' using errcode = 'insufficient_privilege';
  end if;
  update public.witnesses set
      state = case when p_sign then 'signed' else 'declined' end,
      answered_at = now(),
      name = case when p_sign then coalesce((select nullif(btrim(display_name), '') from public.profiles where id = me), 'No name') end
    where id = p_id and witness = me and state = 'asked' returning * into w;
  if not found then raise exception 'this is no longer waiting for an answer' using errcode = 'check_violation'; end if;
  if p_sign then
    perform public.as_server();
    update public.experiments set updated_at = now() where id = w.experiment_id and owner = w.owner and signed_at is not null;
    if not found then raise exception 'this experiment is not in the cloud at the moment' using errcode = 'check_violation'; end if;
  end if;
end
$$;

/* Takes a question back, or clears a no away. A signature stays. */
create or replace function public.witness_withdraw(p_id uuid)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  perform public.require_mfa();
  update public.witnesses set state = 'withdrawn' where id = p_id and owner = auth.uid() and state in ('asked', 'declined');
end
$$;

/* What waits for your signature, and whom you asked. */
create or replace function public.together_state()
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare
  me uuid := auth.uid();
begin
  perform public.require_mfa();
  return jsonb_build_object(
    'asked_of_me', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'person', owner, 'title', title, 'asked_at', asked_at) order by asked_at)
      from public.witnesses where witness = me and state = 'asked'), '[]'),
    'asked_by_me', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'experiment', experiment_id, 'person', witness, 'state', state, 'asked_at', asked_at) order by asked_at)
      from public.witnesses where owner = me and state in ('asked', 'declined')), '[]'));
end
$$;

-- ---------------------------------------------------------------- handing over

/* As before, except that a handover may give a row another owner. */
create or replace function public.sync_row_defaults()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    new.created_at := now();
    new.updated_at := now();
  else
    if new.id is distinct from old.id then
      raise exception 'id cannot change' using errcode = 'check_violation';
    end if;
    if coalesce(current_setting('axolotl.handover', true), '') <> 'yes' then
      new.owner := old.owner;
    end if;
    new.created_at := old.created_at;
    new.updated_at := now();
  end if;
  return new;
end
$$;

-- A lot and its reagent change hands in two steps, so the check waits for both.
alter table public.reagent_lots alter constraint reagent_lots_reagent_fkey deferrable initially immediate;
alter table public.culture_log alter constraint culture_log_line_fkey deferrable initially immediate;

/*
 * The rows of one table that go along. With p_all false that is what is in a
 * lab library. Otherwise all work, but never what is personal: the calendar,
 * notes and to-dos that are not filed under a project or an experiment,
 * storage boxes and samples, and settings.
 */
create or replace function public.handover_rows(p_table text, p_all boolean)
returns text language sql immutable set search_path = ''
as $$
  select case
    when p_table in ('protocol_versions', 'reagents', 'reagent_lots', 'plasmids', 'primers', 'recipes', 'instruments', 'culture_lines', 'culture_log')
      then case when p_all then 'true' else 'lab_id is not null' end
    when not p_all then 'false'
    when p_table in ('projects', 'experiments', 'runs', 'run_entries', 'attachments') then 'true'
    when p_table in ('notes', 'tasks', 'calendar_events') then '(project_id is not null or experiment_ref is not null)'
    else 'false' end
$$;

/* What a handover would move, and which projects are only in their folder. */
create or replace function public.admin_handover_preview(p_from uuid)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare
  t   text;
  lib bigint;
  n   bigint;
  out jsonb := '{}';
begin
  perform public.require_admin();
  foreach t in array array['projects', 'experiments', 'protocol_versions', 'plasmids', 'primers', 'reagents', 'recipes', 'instruments', 'culture_lines'] loop
    execute format('select count(*) filter (where %s), count(*) filter (where %s) from public.%I where owner = $1 and deleted_at is null',
      public.handover_rows(t, false), public.handover_rows(t, true), t) into lib, n using p_from;
    out := out || jsonb_build_object(t, jsonb_build_object('library', lib, 'all', n));
  end loop;
  return jsonb_build_object('kinds', out,
    'offloaded', (select count(*) from public.projects where owner = p_from and offloaded_at is not null and deleted_at is null));
end
$$;

/*
 * Gives what a deactivated person owned to somebody else. Numbers stay as they
 * are, because they are on tubes and in signed records; a project says whose
 * it was. Signatures and the names on entries do not change.
 */
create or replace function public.admin_hand_over(p_from uuid, p_to uuid, p_all boolean)
returns integer language plpgsql security definer set search_path = ''
as $$
declare
  t     text;
  n     integer;
  moved integer := 0;
  was   text;
begin
  perform public.require_admin();
  if p_from = p_to or not exists (select 1 from public.profiles where id = p_from and deactivated_at is not null) then
    raise exception 'deactivate this account first' using errcode = 'check_violation';
  end if;
  if not exists (select 1 from public.profiles where id = p_to and deactivated_at is null) then
    raise exception 'the successor needs an active account' using errcode = 'check_violation';
  end if;
  select coalesce(nullif(btrim(display_name), ''), 'somebody who left') into was from public.profiles where id = p_from;

  perform public.as_server();
  perform set_config('axolotl.handover', 'yes', true);
  set constraints public.reagent_lots_reagent_fkey, public.culture_log_line_fkey deferred;
  if p_all then
    update public.projects set handed_from = was where owner = p_from;
    update public.witnesses set state = 'withdrawn' where owner = p_from and witness = p_to and state = 'asked';
    update public.witnesses set owner = p_to where owner = p_from;
  end if;
  foreach t in array array['projects', 'experiments', 'protocol_versions', 'runs', 'run_entries', 'attachments', 'notes', 'tasks', 'calendar_events',
                           'plasmids', 'primers', 'reagents', 'reagent_lots', 'recipes', 'instruments', 'culture_lines', 'culture_log'] loop
    execute format('update public.%I set owner = $2, updated_at = now() where owner = $1 and %s', t, public.handover_rows(t, p_all)) using p_from, p_to;
    get diagnostics n = row_count;
    moved := moved + n;
  end loop;

  -- What others work on goes on with the new owner; the successor has it now.
  if p_all then
    update public.shares set state = 'stopped', payload = null where from_user = p_from and to_user = p_to and mode = 'collaborate' and state in ('pending', 'accepted');
    update public.shares set state = 'stopped' where from_user = p_from and kind = 'calendar';
    update public.shares set from_user = p_to where from_user = p_from and to_user <> p_to and mode = 'collaborate' and state in ('pending', 'accepted');
  end if;
  update public.shares set state = 'stopped', payload = null where to_user = p_from and state in ('pending', 'accepted');
  update public.witnesses set state = 'withdrawn' where witness = p_from and state = 'asked';
  perform set_config('axolotl.handover', '', true);
  return moved;
end
$$;

-- ---------------------------------------------------------------- who may call what

do $$
declare f text;
begin
  foreach f in array array[
    'witness_ask(uuid, uuid, text)', 'witness_record(uuid)', 'witness_answer(uuid, boolean)', 'witness_withdraw(uuid)', 'together_state()',
    'admin_handover_preview(uuid)', 'admin_hand_over(uuid, uuid, boolean)'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
  foreach f in array array['joined_entry()', 'experiment_witnesses()', 'protect_signed_experiment()', 'as_server()', 'handover_rows(text, boolean)', 'sync_row_defaults()'] loop
    execute format('revoke all on function public.%s from public, anon, authenticated', f);
  end loop;
end
$$;
