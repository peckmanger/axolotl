-- Labs and people (V2.32.0): labs, admins, invitations and the lab library.
--
--   labs          a group of people. A person belongs to one lab at a time.
--   lab_members   who is in which lab, and what they add to it automatically.
--   admins        who may invite people, make labs and move people.
--   invitations   one-time codes an admin hands over in person or by message.
--                 Only a hash is kept, tied to one email address.
--
-- The lab library: protocols, reagents and lots, plasmids, primers, recipes,
-- instruments and cultures get a lab_id. An item with one can be read, and
-- when the lab allows it edited, by everyone in that lab. It still has one
-- owner, whose folder keeps it.
--
-- How a colleague's items are kept apart from yours: they are only returned
-- to a request that asks for them, with the header x-axolotl-scope: lab.
-- Every other request, including those of an older version of the app, sees
-- your own rows and nothing else, exactly as before. The header only narrows
-- what is returned; who may see an item is decided by lab membership.
--
-- Safe to run more than once.

-- ---------------------------------------------------------------- tables

create table if not exists public.labs (
  id         uuid primary key default gen_random_uuid(),
  name       text not null check (char_length(btrim(name)) between 1 and 80),
  -- Who may edit an item in the library: everyone in the lab, or whoever added it.
  edit_rule  text not null default 'everyone' check (edit_rule in ('everyone', 'adder')),
  created_at timestamptz not null default now()
);

create table if not exists public.lab_members (
  user_id    uuid primary key references auth.users (id) on delete cascade,
  lab_id     uuid not null references public.labs (id),
  -- The kinds of thing this person puts in the library as they make them.
  auto_kinds text[] not null default '{}',
  joined_at  timestamptz not null default now()
);
create index if not exists lab_members_lab on public.lab_members (lab_id);

create table if not exists public.admins (
  user_id    uuid primary key references auth.users (id) on delete cascade,
  created_at timestamptz not null default now()
);

create table if not exists public.invitations (
  id         uuid primary key default gen_random_uuid(),
  kind       text not null default 'invite' check (kind in ('invite', 'reset')),
  email      text not null check (email = lower(btrim(email)) and email ~ '^\S+@\S+\.\S+$'),
  lab_id     uuid references public.labs (id),
  -- For a reset: whose account, and whether the authenticator goes too.
  user_id    uuid references auth.users (id) on delete cascade,
  wipe_mfa   boolean not null default false,
  code_hash  text not null check (code_hash ~ '^[0-9a-f]{64}$'),
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '7 days',
  used_at    timestamptz,
  attempts   integer not null default 0
);
create index if not exists invitations_email on public.invitations (email) where used_at is null;

alter table public.profiles add column if not exists avatar         jsonb;
alter table public.profiles add column if not exists deactivated_at timestamptz;
alter table public.profiles add column if not exists wants_lab      uuid references public.labs (id) on delete set null;
alter table public.profiles drop constraint if exists profiles_name_length;
alter table public.profiles add  constraint profiles_name_length check (display_name is null or char_length(display_name) <= 80) not valid;
alter table public.profiles drop constraint if exists profiles_avatar_size;
alter table public.profiles add  constraint profiles_avatar_size check (avatar is null or octet_length(avatar::text) <= 200);
grant update (display_name, avatar, wants_lab) on public.profiles to authenticated;

-- None of these is reachable through the API directly: everything goes through
-- the functions below, which check who is asking.
do $$
declare t text;
begin
  foreach t in array array['labs', 'lab_members', 'admins', 'invitations'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select, insert, update, delete on public.%I to service_role', t);
  end loop;
end
$$;

-- The library's columns, on the nine tables that can be in it.
do $$
declare t text;
begin
  foreach t in array array['protocol_versions', 'reagents', 'reagent_lots', 'plasmids', 'primers', 'recipes', 'instruments', 'culture_lines', 'culture_log'] loop
    execute format('alter table public.%I add column if not exists lab_id uuid references public.labs (id)', t);
    execute format('alter table public.%I add column if not exists added_by uuid references auth.users (id) on delete set null', t);
    execute format('alter table public.%I add column if not exists changed_by uuid references auth.users (id) on delete set null', t);
    execute format('create index if not exists %I on public.%I (lab_id, updated_at) where lab_id is not null', t || '_lab_idx', t);
  end loop;
end
$$;

-- ---------------------------------------------------------------- who is asking

create or replace function public.is_admin()
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.admins a join public.profiles p on p.id = a.user_id
    where a.user_id = auth.uid() and p.deactivated_at is null)
$$;

create or replace function public.my_lab()
returns uuid language sql stable security definer set search_path = ''
as $$
  select m.lab_id from public.lab_members m join public.profiles p on p.id = m.user_id
  where m.user_id = auth.uid() and p.deactivated_at is null
$$;

/* The lab this request asked to see, or null when it only wants its own rows. */
create or replace function public.lab_asked()
returns uuid language sql stable security definer set search_path = ''
as $$
  select case
    when coalesce(nullif(current_setting('request.headers', true), '')::jsonb ->> 'x-axolotl-scope', '') = 'lab'
    then public.my_lab() end
$$;

create or replace function public.lab_can_edit(l uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
  select l is not null and l = public.my_lab()
     and (public.is_admin() or exists (select 1 from public.labs where id = l and edit_rule = 'everyone'))
$$;

/* May this person start a run from this protocol version? Their own, or the lab's. */
create or replace function public.can_run_version(v uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.protocol_versions p
    where p.id = v and p.locked
      and (auth.uid() is null or p.owner = auth.uid() or p.lab_id = public.my_lab()))
$$;

-- ---------------------------------------------------------------- the library

/*
 * Keeps the library's columns honest on every write.
 *
 *   * lab_id cannot be set by saving a row, only through share_with_lab(). So
 *     an app that sends an old copy of a row cannot take it out of the lab.
 *   * A lot follows its reagent, a culture count its culture and a protocol
 *     version its protocol: the same owner and the same lab, whoever adds it.
 *   * Only the person who added something, its owner or an admin removes it.
 */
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
    elsif followed and public.lab_can_edit(p_lab) then
      new.owner := p_owner;
      new.lab_id := p_lab;
    elsif not followed and me is not null and new.owner = me then
      select m.lab_id into new.lab_id from public.lab_members m
        where m.user_id = me and m.lab_id = public.my_lab() and tg_table_name = any (m.auto_kinds);
    end if;
    -- Two people can both write version 3 while one is offline. The second to
    -- arrive becomes version 4 instead of being refused.
    if tg_table_name = 'protocol_versions' then
      if new.lab_id is not null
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

do $$
declare t text;
begin
  foreach t in array array['protocol_versions', 'reagents', 'reagent_lots', 'plasmids', 'primers', 'recipes', 'instruments', 'culture_lines', 'culture_log'] loop
    execute format('drop trigger if exists %I on public.%I', t || '_lab', t);
    execute format('create trigger %I before insert or update on public.%I for each row execute function public.lab_row()', t || '_lab', t);

    execute format('drop policy if exists "%1$s: read own" on public.%1$I', t);
    execute format('drop policy if exists "%1$s: read lab" on public.%1$I', t);
    execute format('create policy "%1$s: read own" on public.%1$I for select to authenticated using (public.can_read(owner))', t);
    execute format('create policy "%1$s: read lab" on public.%1$I for select to authenticated using (lab_id = (select public.lab_asked()))', t);

    execute format('drop policy if exists "%1$s: insert lab" on public.%1$I', t);
    execute format('create policy "%1$s: insert lab" on public.%1$I for insert to authenticated with check (public.lab_can_edit(lab_id))', t);
    execute format('drop policy if exists "%1$s: update lab" on public.%1$I', t);
    execute format('create policy "%1$s: update lab" on public.%1$I for update to authenticated using (public.lab_can_edit(lab_id)) with check (public.lab_can_edit(lab_id))', t);
  end loop;
end
$$;

/* A run may start from a lab protocol, which the plain read rules hide. */
create or replace function public.protect_run_snapshot()
returns trigger language plpgsql set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    if new.protocol_version_id is not null and not public.can_run_version(new.protocol_version_id) then
      raise exception 'a run must start from a locked protocol version' using errcode = 'check_violation';
    end if;
    return new;
  end if;

  if new.protocol_snapshot   is distinct from old.protocol_snapshot
  or new.protocol_version_id is distinct from old.protocol_version_id
  or new.started_at          is distinct from old.started_at then
    raise exception 'the protocol snapshot of run % is immutable', old.id using errcode = 'check_violation';
  end if;
  if old.status in ('finished', 'abandoned') and new.status is distinct from old.status then
    raise exception 'run % is closed', old.id using errcode = 'check_violation';
  end if;
  return new;
end
$$;

/* An entry belongs to a run of your own. Until now only its owner was checked. */
drop policy if exists "run_entries: own run" on public.run_entries;
create policy "run_entries: own run" on public.run_entries as restrictive for insert to authenticated
  with check (exists (select 1 from public.runs r where r.id = run_id and r.owner = (select auth.uid())));

-- ---------------------------------------------------------------- what anyone signed in may call

create or replace function public.require_mfa()
returns void language plpgsql stable set search_path = ''
as $$
begin
  if auth.uid() is null or not public.is_aal2() then
    raise exception 'sign in with your second factor first' using errcode = 'insufficient_privilege';
  end if;
end
$$;

/*
 * Everything the app needs to know about your lab, in one call: who is in it,
 * and for each kind how many of the lab's items are not yours and when the
 * newest changed. The app compares those with what it holds and fetches only
 * what differs.
 */
create or replace function public.lab_state()
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare
  me    uuid := auth.uid();
  mine  uuid;
  kinds jsonb := '{}';
  t     text;
  n     bigint;
  at    timestamptz;
begin
  perform public.require_mfa();
  mine := public.my_lab();
  if mine is not null then
    foreach t in array array['protocol_versions', 'reagents', 'reagent_lots', 'plasmids', 'primers', 'recipes', 'instruments', 'culture_lines', 'culture_log'] loop
      execute format('select count(*), max(updated_at) from public.%I where lab_id = $1 and owner <> $2', t) into n, at using mine, me;
      kinds := kinds || jsonb_build_object(t, jsonb_build_object('n', n, 'latest', at));
    end loop;
  end if;
  return jsonb_build_object(
    'me', me,
    'name', (select display_name from public.profiles where id = me),
    'admin', public.is_admin(),
    'lab', (select jsonb_build_object('id', l.id, 'name', l.name, 'edit_rule', l.edit_rule) from public.labs l where l.id = mine),
    'auto', coalesce((select to_jsonb(auto_kinds) from public.lab_members where user_id = me), '[]'),
    'labs', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'name', name) order by name) from public.labs), '[]'),
    'wants', (select wants_lab from public.profiles where id = me),
    'people', coalesce((
      select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.display_name, 'avatar', p.avatar, 'lab', m.lab_id) order by p.display_name)
      from public.profiles p left join public.lab_members m on m.user_id = p.id
      where p.deactivated_at is null), '[]'),
    'kinds', kinds);
end
$$;

/* Puts your own items into the lab's library, or takes them out again. An
   admin of the lab can take out anyone's. A protocol goes with all its
   versions (pass its template id), a reagent with its lots, a culture with
   its log. An empty list means everything of that kind you have. */
create or replace function public.share_with_lab(p_kind text, p_ids uuid[], p_on boolean)
returns integer language plpgsql security definer set search_path = ''
as $$
declare
  me     uuid := auth.uid();
  mine   uuid;
  key    text := case when p_kind = 'protocol_versions' then 'template_id' else 'id' end;
  target uuid;
  n      integer;
begin
  perform public.require_mfa();
  mine := public.my_lab();
  if mine is null then
    raise exception 'you are not in a lab yet' using errcode = 'check_violation';
  end if;
  if p_kind is null or p_kind not in ('protocol_versions', 'reagents', 'plasmids', 'primers', 'recipes', 'instruments', 'culture_lines') then
    raise exception 'this cannot go into the lab library' using errcode = 'check_violation';
  end if;
  target := case when p_on then mine end;
  perform set_config('axolotl.sharing', 'yes', true);
  execute format(
    'update public.%I set lab_id = $1
      where lab_id is distinct from $1
        and (cardinality($2) = 0 or %I = any ($2))
        and (cardinality($2) > 0 or deleted_at is null)
        and (owner = $3 or (not $4 and $5 and lab_id = $6 and cardinality($2) > 0))', p_kind, key)
    using target, coalesce(p_ids, '{}'), me, p_on, public.is_admin(), mine;
  get diagnostics n = row_count;
  -- What hangs off an item goes where the item goes.
  if p_kind = 'reagents' then
    update public.reagent_lots c set lab_id = p.lab_id from public.reagents p
      where c.reagent_id = p.id and c.lab_id is distinct from p.lab_id and (p.owner = me or p.id = any (p_ids));
  elsif p_kind = 'culture_lines' then
    update public.culture_log c set lab_id = p.lab_id from public.culture_lines p
      where c.line_id = p.id and c.lab_id is distinct from p.lab_id and (p.owner = me or p.id = any (p_ids));
  end if;
  perform set_config('axolotl.sharing', '', true);
  return n;
end
$$;

/* Which kinds you put into the library as you make them. */
create or replace function public.set_lab_auto(p_kinds text[])
returns void language plpgsql security definer set search_path = ''
as $$
begin
  perform public.require_mfa();
  if not coalesce(p_kinds, '{}') <@ array['protocol_versions', 'reagents', 'plasmids', 'primers', 'recipes', 'instruments', 'culture_lines'] then
    raise exception 'unknown kind' using errcode = 'check_violation';
  end if;
  update public.lab_members set auto_kinds = coalesce(p_kinds, '{}') where user_id = auth.uid();
end
$$;

-- ---------------------------------------------------------------- admins

create or replace function public.require_admin()
returns void language plpgsql stable set search_path = ''
as $$
begin
  perform public.require_mfa();
  if not public.is_admin() then
    raise exception 'only an admin can do this' using errcode = 'insufficient_privilege';
  end if;
end
$$;

create or replace function public.admin_overview()
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare
  t     text;
  used  jsonb := '{}';
  r     record;
begin
  perform public.require_admin();
  foreach t in array array['projects', 'experiments', 'protocol_versions', 'runs', 'run_entries', 'calendar_events', 'tasks', 'notes',
                           'culture_lines', 'culture_log', 'plasmids', 'primers', 'reagents', 'reagent_lots', 'recipes',
                           'storage_units', 'sample_boxes', 'samples', 'sample_events', 'instruments', 'user_settings'] loop
    for r in execute format('select x.owner, sum(pg_column_size(x.*))::bigint as bytes from public.%I x group by x.owner', t) loop
      used := used || jsonb_build_object(r.owner::text, coalesce((used ->> r.owner::text)::bigint, 0) + r.bytes);
    end loop;
  end loop;
  return jsonb_build_object(
    'labs', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'name', name, 'edit_rule', edit_rule) order by name) from public.labs), '[]'),
    'people', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', u.id, 'email', u.email, 'name', p.display_name, 'avatar', p.avatar, 'lab', m.lab_id, 'wants', p.wants_lab,
        'admin', a.user_id is not null, 'deactivated_at', p.deactivated_at, 'last_sign_in_at', u.last_sign_in_at,
        'bytes', coalesce((used ->> u.id::text)::bigint, 0)) order by coalesce(p.display_name, u.email))
      from auth.users u join public.profiles p on p.id = u.id
      left join public.lab_members m on m.user_id = u.id
      left join public.admins a on a.user_id = u.id), '[]'),
    'invitations', coalesce((
      select jsonb_agg(jsonb_build_object('id', id, 'kind', kind, 'email', email, 'lab', lab_id, 'expires_at', expires_at) order by created_at desc)
      from public.invitations where used_at is null and expires_at > now()), '[]'));
end
$$;

create or replace function public.admin_save_lab(p_id uuid, p_name text, p_edit_rule text)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare out uuid;
begin
  perform public.require_admin();
  insert into public.labs (id, name, edit_rule) values (coalesce(p_id, gen_random_uuid()), btrim(p_name), coalesce(p_edit_rule, 'everyone'))
    on conflict (id) do update set name = excluded.name, edit_rule = excluded.edit_rule
    returning id into out;
  return out;
end
$$;

/* Moves a person to a lab, or out of any lab. What they added stays with the lab. */
create or replace function public.admin_move(p_user uuid, p_lab uuid)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  perform public.require_admin();
  if p_lab is null then
    delete from public.lab_members where user_id = p_user;
  else
    insert into public.lab_members (user_id, lab_id) values (p_user, p_lab)
      on conflict (user_id) do update set lab_id = excluded.lab_id, joined_at = now();
  end if;
  update public.profiles set wants_lab = null where id = p_user;
end
$$;

create or replace function public.admin_set_admin(p_user uuid, p_on boolean)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  perform public.require_admin();
  if p_on then
    insert into public.admins (user_id) values (p_user) on conflict do nothing;
  elsif p_user = auth.uid() then
    raise exception 'another admin has to take this away from you' using errcode = 'check_violation';
  else
    delete from public.admins where user_id = p_user;
  end if;
end
$$;

/* Closes or reopens an account to the lab. The server function also stops or
   allows signing in; it calls this first, so the rules are checked here. */
create or replace function public.admin_set_active(p_user uuid, p_on boolean)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  perform public.require_admin();
  if p_user = auth.uid() then
    raise exception 'you cannot deactivate yourself' using errcode = 'check_violation';
  end if;
  update public.profiles set deactivated_at = case when p_on then null else now() end where id = p_user;
  if not found then raise exception 'no such account' using errcode = 'check_violation'; end if;
end
$$;

/* Keeps the hash of a code the admin's own device made up. The code itself is
   never sent here. A new invitation replaces an open one for that address. */
create or replace function public.admin_invite(p_email text, p_lab uuid, p_hash text)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare
  out  uuid;
  addr text := lower(btrim(p_email));
begin
  perform public.require_admin();
  if exists (select 1 from auth.users where lower(email) = addr) then
    raise exception 'this address already has an account' using errcode = 'check_violation';
  end if;
  delete from public.invitations where email = addr and used_at is null;
  insert into public.invitations (kind, email, lab_id, code_hash, created_by) values ('invite', addr, p_lab, p_hash, auth.uid()) returning id into out;
  return out;
end
$$;

create or replace function public.admin_reset(p_user uuid, p_hash text, p_wipe_mfa boolean)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare
  out  uuid;
  addr text;
begin
  perform public.require_admin();
  select lower(email) into addr from auth.users where id = p_user;
  if addr is null then raise exception 'no such account' using errcode = 'check_violation'; end if;
  delete from public.invitations where email = addr and used_at is null;
  insert into public.invitations (kind, email, user_id, wipe_mfa, code_hash, created_by, expires_at)
    values ('reset', addr, p_user, coalesce(p_wipe_mfa, false), p_hash, auth.uid(), now() + interval '1 day') returning id into out;
  return out;
end
$$;

create or replace function public.admin_cancel_invitation(p_id uuid)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  perform public.require_admin();
  delete from public.invitations where id = p_id and used_at is null;
end
$$;

-- ---------------------------------------------------------------- the server function's own calls

/* Spends a code, once. A wrong one counts against the address's open codes,
   which stop working after ten. */
create or replace function public.claim_invitation(p_email text, p_hash text)
returns setof public.invitations language plpgsql security definer set search_path = ''
as $$
begin
  return query update public.invitations set used_at = now()
    where email = lower(btrim(p_email)) and code_hash = p_hash and used_at is null and expires_at > now() and attempts < 10
    returning *;
  if not found then
    update public.invitations set attempts = attempts + 1 where email = lower(btrim(p_email)) and used_at is null;
  end if;
end
$$;

/* Gives a code back when the account could not be made after all. */
create or replace function public.release_invitation(p_id uuid)
returns void language sql security definer set search_path = ''
as $$ update public.invitations set used_at = null where id = p_id $$;

/* Deleting an account deletes everything it owns. While that includes items
   the lab uses, it is refused: deactivate the account instead. */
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
  return old;
end
$$;
create or replace trigger keep_lab_owner before delete on auth.users for each row execute function public.keep_lab_owner();

-- ---------------------------------------------------------------- who may call what

do $$
declare f text;
begin
  foreach f in array array[
    'is_admin()', 'my_lab()', 'lab_asked()', 'lab_can_edit(uuid)', 'can_run_version(uuid)', 'lab_state()', 'require_mfa()', 'require_admin()',
    'share_with_lab(text, uuid[], boolean)', 'set_lab_auto(text[])',
    'admin_overview()', 'admin_save_lab(uuid, text, text)', 'admin_move(uuid, uuid)', 'admin_set_admin(uuid, boolean)', 'admin_set_active(uuid, boolean)',
    'admin_invite(text, uuid, text)', 'admin_reset(uuid, text, boolean)', 'admin_cancel_invitation(uuid)'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
  foreach f in array array['claim_invitation(text, text)', 'release_invitation(uuid)'] loop
    execute format('revoke all on function public.%s from public, anon, authenticated', f);
    execute format('grant execute on function public.%s to service_role', f);
  end loop;
  foreach f in array array['lab_row()', 'keep_lab_owner()', 'protect_run_snapshot()'] loop
    execute format('revoke all on function public.%s from public, anon, authenticated', f);
  end loop;
end
$$;

-- ---------------------------------------------------------------- the first admin

-- The oldest account becomes the first admin, once. The list this prints is
-- the check: it should show your address and nobody else's.
insert into public.profiles (id) select id from auth.users on conflict do nothing;
insert into public.admins (user_id)
  select id from auth.users where not exists (select 1 from public.admins) order by created_at limit 1;
select u.email as admin from public.admins a join auth.users u on u.id = a.user_id;
