-- Sharing with one person (V2.34.0).
--
--   shares   one row per item and person. Two ways:
--              copy         the other person gets their own, made from a
--                           snapshot (payload) that is dropped once it is made
--              collaborate  one item that both work on; for a calendar this
--                           means that the other person may look at it
--
-- Nothing is visible to the other person until they accept, apart from the
-- title and who sent it.
--
-- As with the lab library, somebody else's rows are only returned to a request
-- that asks for them, here with the header x-axolotl-scope: shared. Every
-- other request, including those of an older version of the app, sees your own
-- rows and nothing else. The header only narrows; who may see an item is
-- decided by the shares table.
--
-- Safe to run more than once. Needs 20261223120000_labs.sql first.

-- ---------------------------------------------------------------- tables

create table if not exists public.shares (
  id           uuid primary key default gen_random_uuid(),
  from_user    uuid not null references auth.users (id) on delete cascade,
  to_user      uuid not null references auth.users (id) on delete cascade,
  kind         text not null check (kind in ('protocol', 'experiment', 'project', 'calendar')),
  -- The protocol's template id, the experiment or the project. A calendar has none.
  item_id      uuid,
  title        text not null check (char_length(title) between 1 and 200),
  mode         text not null check (mode in ('copy', 'collaborate')),
  state        text not null default 'pending' check (state in ('pending', 'accepted', 'declined', 'stopped')),
  payload      jsonb,
  -- Where the other person wants a copied experiment to go.
  into_project uuid,
  -- A shared project's number in the other person's list: C1, C2. Never used twice.
  number       integer,
  created_at   timestamptz not null default now(),
  answered_at  timestamptz,
  copied_at    timestamptz,
  check (from_user <> to_user),
  check ((kind = 'calendar') = (item_id is null)),
  check (kind <> 'calendar' or mode = 'collaborate')
);
create index if not exists shares_to   on public.shares (to_user, state);
create index if not exists shares_from on public.shares (from_user, state);
create unique index if not exists shares_number on public.shares (to_user, number) where number is not null;
create unique index if not exists shares_open on public.shares (from_user, to_user, kind, coalesce(item_id, from_user))
  where mode = 'collaborate' and state in ('pending', 'accepted');

alter table public.shares enable row level security;
revoke all on public.shares from anon, authenticated;
grant select, insert, update, delete on public.shares to service_role;

-- Who added an experiment or a project, and who changed it last.
do $$
declare t text;
begin
  foreach t in array array['projects', 'experiments'] loop
    execute format('alter table public.%I add column if not exists added_by uuid references auth.users (id) on delete set null', t);
    execute format('alter table public.%I add column if not exists changed_by uuid references auth.users (id) on delete set null', t);
  end loop;
end
$$;

-- ---------------------------------------------------------------- what is shared with me

/* The ids found under any of these keys, anywhere in a JSON document. */
create or replace function public.json_ids(j jsonb, keys text[])
returns uuid[] language sql immutable set search_path = ''
as $$
  select coalesce(array_agg(distinct (v #>> '{}')::uuid), '{}')
  from unnest(keys) k, jsonb_path_query(coalesce(j, 'null'), ('$.**.' || quote_ident(k))::jsonpath) v
  where v #>> '{}' ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
$$;

/*
 * Everything of one kind that others have shared with the person asking, by
 * the id it is found under: a protocol version by its template, a run's entry
 * by its run, a calendar entry by its owner, the rest by their own id.
 *
 *   * A shared project brings its sub-projects, their experiments, the
 *     protocols those use, and the notes and to-dos filed in it.
 *   * A shared experiment brings its runs, and the protocols it uses to read.
 *   * A protocol brings the plasmids and primers it points at, to read.
 *
 * With p_edit, only what may be changed. An item counts only while it still
 * belongs to the person who shared it.
 */
create or replace function public.share_set(p_kind text, p_edit boolean)
returns uuid[] language plpgsql stable security definer set search_path = ''
as $$
declare
  me        uuid := auth.uid();
  projects  uuid[];
  inside    uuid[];
  exps      uuid[];
  templates uuid[];
  readable  uuid[];
  out       uuid[];
begin
  if me is null
     or not exists (select 1 from public.shares where to_user = me and state = 'accepted' and mode = 'collaborate')
     or exists (select 1 from public.profiles where id = me and deactivated_at is not null) then
    return '{}';
  end if;
  if p_kind = 'calendar_events' then
    if p_edit then return '{}'; end if;
    return (select coalesce(array_agg(from_user), '{}') from public.shares
            where to_user = me and state = 'accepted' and kind = 'calendar');
  end if;

  with recursive tree as (
    select p.id, p.owner from public.shares s join public.projects p on p.id = s.item_id and p.owner = s.from_user
      where s.to_user = me and s.state = 'accepted' and s.mode = 'collaborate' and s.kind = 'project'
    union
    select c.id, c.owner from tree t join public.projects c on c.parent_id = t.id and c.owner = t.owner
  ) select coalesce(array_agg(id), '{}') into projects from tree;
  if p_kind = 'projects' then return projects; end if;

  select coalesce(array_agg(x.id), '{}') into inside
    from public.experiments x join public.projects p on p.id = x.project_id and p.owner = x.owner
    where x.project_id = any (projects);
  if p_kind = 'notes' or p_kind = 'tasks' then
    if p_edit then return '{}'; end if;
    execute format(
      'select coalesce(array_agg(n.id), ''{}'') from public.%I n
        where (n.project_id = any ($1) and n.owner = (select owner from public.projects where id = n.project_id))
           or (n.experiment_ref = any ($2) and n.owner = (select owner from public.experiments where id = n.experiment_ref))', p_kind)
      into out using projects, inside;
    return out;
  end if;

  select coalesce(array_agg(x.id), '{}') || inside into exps
    from public.shares s join public.experiments x on x.id = s.item_id and x.owner = s.from_user
    where s.to_user = me and s.state = 'accepted' and s.mode = 'collaborate' and s.kind = 'experiment'
      and x.id <> all (inside);
  if p_kind = 'experiments' then return exps; end if;
  if p_kind = 'runs' then
    if p_edit then return '{}'; end if;
    return (select coalesce(array_agg(r.id), '{}') from public.runs r join public.experiments x on x.id::text = r.experiment_ref and x.owner = r.owner
            where x.id = any (exps));
  end if;

  select coalesce(array_agg(distinct v.template_id), '{}') into templates
    from public.shares s join public.protocol_versions v on v.template_id = s.item_id and v.owner = s.from_user
    where s.to_user = me and s.state = 'accepted' and s.mode = 'collaborate' and s.kind = 'protocol';
  select coalesce(array_agg(distinct v.template_id), '{}') into out
    from public.experiments x
    cross join lateral unnest(public.json_ids(x.settings, array['templateId']) || x.protocol_template_id) as u (template)
    join public.protocol_versions v on v.template_id = u.template and v.owner = x.owner
    where x.id = any (inside);
  templates := templates || out;
  if p_kind = 'protocol_versions' and p_edit then return templates; end if;
  select coalesce(array_agg(distinct v.template_id), '{}') into out
    from public.experiments x
    cross join lateral unnest(public.json_ids(x.settings, array['templateId']) || x.protocol_template_id) as u (template)
    join public.protocol_versions v on v.template_id = u.template and v.owner = x.owner
    where x.id = any (exps);
  readable := templates || out;
  if p_kind = 'protocol_versions' then return readable; end if;

  if p_edit then return '{}'; end if;
  if p_kind = 'plasmids' then
    return (select coalesce(array_agg(distinct d.id), '{}') from public.protocol_versions v
            cross join lateral unnest(public.json_ids(v.modules, array['plasmidId'])) as u (item)
            join public.plasmids d on d.id = u.item and d.owner = v.owner
            where v.template_id = any (readable));
  elsif p_kind = 'primers' then
    return (select coalesce(array_agg(distinct d.id), '{}') from public.protocol_versions v
            cross join lateral unnest(public.json_ids(v.modules, array['forwardPrimerId', 'reversePrimerId'])) as u (item)
            join public.primers d on d.id = u.item and d.owner = v.owner
            where v.template_id = any (readable));
  end if;
  return '{}';
end
$$;

/* The same, for a request that says it wants what others shared. */
create or replace function public.shared_asked(p_kind text, p_edit boolean)
returns uuid[] language sql stable set search_path = ''
as $$
  select case
    when coalesce(nullif(current_setting('request.headers', true), '')::jsonb ->> 'x-axolotl-scope', '') = 'shared'
    then public.share_set(p_kind, p_edit) else '{}' end
$$;

/*
 * Pointing at something is a way to read it: a protocol brings its plasmids,
 * an experiment its protocols. So when you change somebody else's item, it may
 * only start pointing at things of theirs that you can see already. p_known is
 * what it pointed at before.
 */
create or replace function public.check_borrowed(p_me uuid, p_owner uuid, p_ids uuid[], p_known uuid[])
returns void language plpgsql stable security definer set search_path = ''
as $$
declare
  added uuid[];
begin
  if p_me is null or p_me = p_owner then return; end if;
  select coalesce(array_agg(u), '{}') into added from unnest(p_ids) u where u is not null and u <> all (coalesce(p_known, '{}'));
  if cardinality(added) = 0 then return; end if;
  if exists (select 1 from public.plasmids where id = any (added) and owner = p_owner and lab_id is distinct from coalesce(public.my_lab(), id)
               and id <> all (public.share_set('plasmids', false)))
     or exists (select 1 from public.primers where id = any (added) and owner = p_owner and lab_id is distinct from coalesce(public.my_lab(), id)
               and id <> all (public.share_set('primers', false)))
     or exists (select 1 from public.protocol_versions where template_id = any (added) and owner = p_owner and lab_id is distinct from coalesce(public.my_lab(), id)
               and template_id <> all (public.share_set('protocol_versions', false))) then
    raise exception 'this points at something that is not shared with you' using errcode = 'check_violation';
  end if;
end
$$;

-- ---------------------------------------------------------------- keeping shared rows honest

/*
 * Projects and experiments, on every write.
 *
 *   * An experiment made inside a project shared with you belongs to that
 *     project's owner, whose folder keeps it.
 *   * Somebody who works on your item changes what is in it. Its number, its
 *     place, its signature and whether it exists stay yours: whatever they
 *     send for those is ignored. They may delete an experiment they added.
 */
create or replace function public.shared_row()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
  me      uuid := auth.uid();
  p_owner uuid;
begin
  if tg_op = 'INSERT' then
    if tg_table_name = 'experiments' and me is not null then
      select p.owner into p_owner from public.projects p
        where p.id = new.project_id and p.owner <> me and p.id = any (public.share_set('projects', true));
      if found then
        new.owner := p_owner;
        new.signed_at := null;
        new.signed_by := null;
      end if;
      -- Saving a changed experiment arrives here first, as an insert.
      perform public.check_borrowed(me, coalesce(x.owner, new.owner), public.json_ids(new.settings, array['templateId']) || new.protocol_template_id,
          public.json_ids(x.settings, array['templateId']) || x.protocol_template_id)
        from (select 1) as one left join public.experiments x on x.id = new.id;
    end if;
    new.added_by := me;
    new.changed_by := me;
    return new;
  end if;

  new.added_by := old.added_by;
  new.changed_by := coalesce(me, old.changed_by);
  if me is null or me = old.owner then return new; end if;
  new.code := old.code;
  if old.deleted_at is not null or old.added_by is distinct from me then new.deleted_at := old.deleted_at; end if;
  if tg_table_name = 'experiments' then
    new.project_id := old.project_id;
    new.signed_at := old.signed_at;
    new.signed_by := old.signed_by;
    new.corrections := old.corrections;
    perform public.check_borrowed(me, old.owner, public.json_ids(new.settings, array['templateId']) || new.protocol_template_id,
      public.json_ids(old.settings, array['templateId']) || old.protocol_template_id);
  else
    new.parent_id := old.parent_id;
    new.offloaded_at := old.offloaded_at;
  end if;
  return new;
end
$$;

/* As in the labs migration, and also: a new version of a protocol shared with
   you belongs to that protocol's owner. */
create or replace function public.lab_row()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
  me       uuid := auth.uid();
  p_owner  uuid;
  p_lab    uuid;
  followed boolean := false;
begin
  if tg_op = 'INSERT' then
    new.lab_id := null;
    if tg_table_name = 'reagent_lots' then
      select owner, lab_id into p_owner, p_lab from public.reagents where id = new.reagent_id;
      followed := true;
    elsif tg_table_name = 'culture_log' then
      select owner, lab_id into p_owner, p_lab from public.culture_lines where id = new.line_id;
      followed := true;
    elsif tg_table_name = 'protocol_versions' then
      select owner, lab_id into p_owner, p_lab from public.protocol_versions
        where template_id = new.template_id order by (lab_id is not null) desc, version_no desc limit 1;
      followed := found;
    end if;
    if followed and p_owner = new.owner then
      new.lab_id := p_lab;
    elsif followed and (public.lab_can_edit(p_lab)
                        or (tg_table_name = 'protocol_versions' and (to_jsonb(new) ->> 'template_id')::uuid = any (public.share_set('protocol_versions', true)))) then
      new.owner := p_owner;
      new.lab_id := p_lab;
    elsif not followed and me is not null and new.owner = me then
      select m.lab_id into new.lab_id from public.lab_members m
        where m.user_id = me and m.lab_id = public.my_lab() and tg_table_name = any (m.auto_kinds);
    end if;
    -- Two people can both write version 3 while one is offline. The second to
    -- arrive becomes version 4 instead of being refused.
    if tg_table_name = 'protocol_versions' then
      perform public.check_borrowed(me, new.owner, public.json_ids(new.modules, array['plasmidId', 'forwardPrimerId', 'reversePrimerId']),
        (select public.json_ids(jsonb_agg(v.modules), array['plasmidId', 'forwardPrimerId', 'reversePrimerId']) from public.protocol_versions v where v.template_id = new.template_id));
      if (new.lab_id is not null or new.owner is distinct from me
          or exists (select 1 from public.shares where from_user = new.owner and mode = 'collaborate' and state = 'accepted'))
         and exists (select 1 from public.protocol_versions
                     where owner = new.owner and template_id = new.template_id and version_no = new.version_no and id <> new.id) then
        select max(version_no) + 1 into new.version_no from public.protocol_versions
          where owner = new.owner and template_id = new.template_id;
      end if;
    end if;
    new.added_by := me;
    new.changed_by := me;
    return new;
  end if;

  new.added_by := old.added_by;
  new.changed_by := coalesce(me, old.changed_by);
  if tg_table_name = 'protocol_versions' then
    perform public.check_borrowed(me, old.owner, public.json_ids(new.modules, array['plasmidId', 'forwardPrimerId', 'reversePrimerId']),
      (select public.json_ids(jsonb_agg(v.modules), array['plasmidId', 'forwardPrimerId', 'reversePrimerId']) from public.protocol_versions v where v.template_id = new.template_id));
  end if;
  if coalesce(current_setting('axolotl.sharing', true), '') <> 'yes' then
    new.lab_id := old.lab_id;
  end if;
  -- A colleague edits an item; they do not move it to another parent.
  if me is not null and me <> old.owner
     and (to_jsonb(new) -> 'reagent_id'  is distinct from to_jsonb(old) -> 'reagent_id'
       or to_jsonb(new) -> 'line_id'     is distinct from to_jsonb(old) -> 'line_id'
       or to_jsonb(new) -> 'template_id' is distinct from to_jsonb(old) -> 'template_id') then
    raise exception 'only its owner can move this' using errcode = 'check_violation';
  end if;
  if me is not null and me <> old.owner and me is distinct from old.added_by and not public.is_admin()
     and (to_jsonb(new) -> 'deleted_at'  is distinct from to_jsonb(old) -> 'deleted_at'
       or to_jsonb(new) -> 'archived_at' is distinct from to_jsonb(old) -> 'archived_at') then
    raise exception 'only the person who added this, or an admin, can remove it' using errcode = 'check_violation';
  end if;
  return new;
end
$$;

/* As before, without the two columns the server keeps itself. */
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
  if jsonb_strip_nulls(to_jsonb(new) - 'corrections' - 'updated_at' - 'created_at' - 'owner' - 'added_by' - 'changed_by')
     is distinct from
     jsonb_strip_nulls(to_jsonb(old) - 'corrections' - 'updated_at' - 'created_at' - 'owner' - 'added_by' - 'changed_by') then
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

/* A run may also start from a protocol somebody shared with you. */
create or replace function public.can_run_version(v uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.protocol_versions p
    where p.id = v and p.locked
      and (auth.uid() is null or p.owner = auth.uid() or p.lab_id = public.my_lab()
           or p.template_id = any (public.share_set('protocol_versions', false))))
$$;

/* An account somebody still works with is deactivated, not deleted. */
create or replace function public.keep_lab_owner()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
  t     text;
  found_one boolean;
begin
  foreach t in array array['protocol_versions', 'reagents', 'plasmids', 'primers', 'recipes', 'instruments', 'culture_lines'] loop
    execute format('select exists (select 1 from public.%I where owner = $1 and lab_id is not null)', t) into found_one using old.id;
    if found_one then
      raise exception 'this account owns items in a lab library; deactivate it instead' using errcode = 'check_violation';
    end if;
  end loop;
  if exists (select 1 from public.shares where from_user = old.id and mode = 'collaborate' and state = 'accepted') then
    raise exception 'this account shares items somebody still works on; deactivate it instead' using errcode = 'check_violation';
  end if;
  return old;
end
$$;

do $$
declare
  t   text;
  key text;
begin
  foreach t in array array['projects', 'experiments'] loop
    execute format('drop trigger if exists %I on public.%I', t || '_shared', t);
    execute format('create trigger %I before insert or update on public.%I for each row execute function public.shared_row()', t || '_shared', t);
  end loop;

  -- To read.
  foreach t in array array['projects', 'experiments', 'protocol_versions', 'plasmids', 'primers', 'runs', 'run_entries', 'notes', 'tasks', 'calendar_events'] loop
    key := case t when 'protocol_versions' then 'template_id' when 'run_entries' then 'run_id' when 'calendar_events' then 'owner' else 'id' end;
    execute format('drop policy if exists "%1$s: read shared" on public.%1$I', t);
    execute format(
      'create policy "%1$s: read shared" on public.%1$I for select to authenticated
         using (%2$I = any ((select public.shared_asked(%3$L, false))::uuid[]))',
      t, key, case t when 'run_entries' then 'runs' else t end);
  end loop;

  -- To change.
  foreach t in array array['projects', 'experiments', 'protocol_versions'] loop
    key := case t when 'protocol_versions' then 'template_id' else 'id' end;
    execute format('drop policy if exists "%1$s: update shared" on public.%1$I', t);
    execute format(
      'create policy "%1$s: update shared" on public.%1$I for update to authenticated
         using (%2$I = any ((select public.shared_asked(%1$L, true))::uuid[]))
         with check (%2$I = any ((select public.shared_asked(%1$L, true))::uuid[]))', t, key);
  end loop;
  -- An experiment that is being made is not in the list yet, so the server can
  -- only hand it back by asking about its project.
  drop policy if exists "experiments: read shared, new" on public.experiments;
  create policy "experiments: read shared, new" on public.experiments for select to authenticated
    using (project_id = any ((select public.shared_asked('projects', true))::uuid[])
      and exists (select 1 from public.projects p where p.id = project_id and p.owner = experiments.owner));
  drop policy if exists "experiments: insert shared" on public.experiments;
  create policy "experiments: insert shared" on public.experiments for insert to authenticated
    with check (project_id = any ((select public.shared_asked('projects', true))::uuid[]));
  drop policy if exists "protocol_versions: insert shared" on public.protocol_versions;
  create policy "protocol_versions: insert shared" on public.protocol_versions for insert to authenticated
    with check (template_id = any ((select public.shared_asked('protocol_versions', true))::uuid[]));
end
$$;

-- ---------------------------------------------------------------- what the app calls

/* Offers an item to one or more people. Returns how many were asked. */
create or replace function public.share_send(p_to uuid[], p_kind text, p_item uuid, p_title text, p_mode text, p_payload jsonb default null)
returns integer language plpgsql security definer set search_path = ''
as $$
declare
  me    uuid := auth.uid();
  who   uuid;
  mine  boolean := true;
  n     integer := 0;
begin
  perform public.require_mfa();
  if exists (select 1 from public.profiles where id = me and deactivated_at is not null) then
    raise exception 'this account is deactivated' using errcode = 'insufficient_privilege';
  end if;
  if p_mode = 'collaborate' then
    p_payload := null;
    if p_kind = 'protocol' then
      select exists (select 1 from public.protocol_versions where template_id = p_item and owner = me and deleted_at is null) into mine;
    elsif p_kind = 'experiment' then
      select exists (select 1 from public.experiments where id = p_item and owner = me and deleted_at is null) into mine;
    elsif p_kind = 'project' then
      select exists (select 1 from public.projects where id = p_item and owner = me and deleted_at is null and offloaded_at is null) into mine;
    end if;
    if not mine then
      raise exception 'you can only collaborate on something of your own that is in the cloud' using errcode = 'check_violation';
    end if;
  elsif p_payload is null or octet_length(p_payload::text) > 5000000 then
    raise exception 'this is too large to send' using errcode = 'check_violation';
  end if;
  if (select count(*) from public.shares where from_user = me and state = 'pending') + coalesce(cardinality(p_to), 0) > 200 then
    raise exception 'too many shares are waiting for an answer' using errcode = 'check_violation';
  end if;
  for who in select distinct u from unnest(p_to) u join public.profiles p on p.id = u where p.deactivated_at is null and u <> me loop
    insert into public.shares (from_user, to_user, kind, item_id, title, mode, payload)
      values (me, who, p_kind, case when p_kind <> 'calendar' then p_item end, left(coalesce(nullif(btrim(p_title), ''), 'Untitled'), 200), p_mode, p_payload)
      on conflict do nothing;
    if found then n := n + 1; end if;
  end loop;
  return n;
end
$$;

/* Accepts or declines what somebody offered you. */
create or replace function public.share_answer(p_id uuid, p_accept boolean, p_into uuid default null)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  me uuid := auth.uid();
begin
  perform public.require_mfa();
  -- One answer at a time per person, so two projects cannot get one number.
  perform pg_advisory_xact_lock(hashtextextended(me::text, 0));
  update public.shares s set
      state = case when p_accept then 'accepted' else 'declined' end,
      answered_at = now(),
      into_project = case when p_accept and mode = 'copy' then p_into end,
      payload = case when p_accept then payload end,
      number = case when p_accept and mode = 'collaborate' and kind = 'project'
                    then (select coalesce(max(o.number), 0) + 1 from public.shares o where o.to_user = me) end
    where id = p_id and to_user = me and state = 'pending';
  if not found then raise exception 'this is no longer waiting for an answer' using errcode = 'check_violation'; end if;
end
$$;

/* Ends a share, from either side: withdraws an offer, stops working together,
   or clears an answered line away. A copy that was taken stays taken. */
create or replace function public.share_stop(p_id uuid)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  perform public.require_mfa();
  update public.shares set state = 'stopped', payload = null
    where id = p_id and auth.uid() in (from_user, to_user)
      and not (state = 'accepted' and mode = 'copy' and copied_at is null and from_user = auth.uid());
end
$$;

/* What a copy you accepted consists of, and saying that it has been made. */
create or replace function public.share_payload(p_id uuid)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
begin
  perform public.require_mfa();
  return (select payload from public.shares where id = p_id and to_user = auth.uid() and mode = 'copy' and state = 'accepted' and copied_at is null);
end
$$;
create or replace function public.share_copied(p_id uuid)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  perform public.require_mfa();
  update public.shares set copied_at = now(), payload = null
    where id = p_id and to_user = auth.uid() and mode = 'copy' and state = 'accepted' and copied_at is null;
end
$$;

/*
 * Everything the app needs to know about sharing, in one call: what others
 * offer or share with you, what you share, what of it you may change, and per
 * kind a fingerprint of the rows, so the app fetches only what differs.
 */
create or replace function public.share_state()
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare
  me    uuid := auth.uid();
  kinds jsonb := '{}';
  t     text;
  key   text;
  n     bigint;
  at    timestamptz;
  sig   text;
begin
  perform public.require_mfa();
  foreach t in array array['projects', 'experiments', 'protocol_versions', 'plasmids', 'primers', 'runs', 'run_entries', 'notes', 'tasks', 'calendar_events'] loop
    key := case t when 'protocol_versions' then 'template_id' when 'run_entries' then 'run_id' when 'calendar_events' then 'owner' else 'id' end;
    execute format('select count(*), max(updated_at), md5(coalesce(string_agg(id::text, '','' order by id), '''')) from public.%I where %I = any ($1) and owner <> $2', t, key)
      into n, at, sig using public.share_set(case t when 'run_entries' then 'runs' else t end, false), me;
    kinds := kinds || jsonb_build_object(t, jsonb_build_object('n', n, 'latest', at, 'sig', sig));
  end loop;
  return jsonb_build_object(
    'me', me,
    'with_me', coalesce((
      select jsonb_agg(jsonb_build_object('id', id, 'person', from_user, 'kind', kind, 'title', title, 'mode', mode, 'state', state,
        'item', case when state = 'accepted' then item_id end, 'number', number, 'into', into_project,
        'created_at', created_at, 'answered_at', answered_at, 'copied_at', copied_at) order by created_at desc)
      from public.shares where to_user = me and state in ('pending', 'accepted')), '[]'),
    'by_me', coalesce((
      select jsonb_agg(jsonb_build_object('id', id, 'person', to_user, 'kind', kind, 'title', title, 'mode', mode, 'state', state,
        'item', item_id, 'number', null, 'into', null,
        'created_at', created_at, 'answered_at', answered_at, 'copied_at', copied_at) order by created_at desc)
      from public.shares where from_user = me and state <> 'stopped'), '[]'),
    'edit', jsonb_build_object(
      'projects', to_jsonb(public.share_set('projects', true)),
      'experiments', to_jsonb(public.share_set('experiments', true)),
      'protocol_versions', to_jsonb(public.share_set('protocol_versions', true))),
    'kinds', kinds);
end
$$;

-- ---------------------------------------------------------------- who may call what

do $$
declare f text;
begin
  foreach f in array array[
    'share_set(text, boolean)', 'shared_asked(text, boolean)', 'can_run_version(uuid)',
    'share_send(uuid[], text, uuid, text, text, jsonb)', 'share_answer(uuid, boolean, uuid)', 'share_stop(uuid)',
    'share_payload(uuid)', 'share_copied(uuid)', 'share_state()'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
  foreach f in array array['json_ids(jsonb, text[])', 'check_borrowed(uuid, uuid, uuid[], uuid[])', 'shared_row()', 'lab_row()', 'protect_signed_experiment()', 'keep_lab_owner()'] loop
    execute format('revoke all on function public.%s from public, anon, authenticated', f);
  end loop;
end
$$;
