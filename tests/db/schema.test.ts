import { as, freshDb, USER_A, USER_B, type Db } from './pg'

// The integrity rules live in Postgres, so they hold whatever the app does.
// Every test here runs SQL as a signed-in API user against the real migration.

const A2 = { user: USER_A, aal: 'aal2' as const }
const B2 = { user: USER_B, aal: 'aal2' as const }
const uuid = () => crypto.randomUUID()

let db: Db
beforeAll(async () => {
  db = await freshDb()
})
beforeEach(async () => {
  await db.exec('truncate attachments, notes, tasks, experiments, run_entries, runs, protocol_versions, projects, calendar_events, mfa_recovery_codes cascade')
})

const q = (sql: string, params: unknown[] = []) => db.query<Record<string, unknown>>(sql, params)

async function insertTask(who = A2, id = uuid(), title = 'Order FBS') {
  await as(db, who, () => q(`insert into tasks (id, title) values ($1, $2)`, [id, title]))
  return id
}

async function lockedVersion(who = A2) {
  const id = uuid()
  await as(db, who, () =>
    q(`insert into protocol_versions (id, template_id, version_no, name, modules, locked) values ($1, $2, 1, 'Sorbitol sync', '[{"type":"timer","min":10}]', true)`, [id, uuid()]),
  )
  return id
}

describe('row level security', () => {
  it('each user sees only their own rows', async () => {
    await insertTask(A2, uuid(), 'A task')
    await insertTask(B2, uuid(), 'B task')
    const a = await as(db, A2, () => q('select title from tasks'))
    const b = await as(db, B2, () => q('select title from tasks'))
    expect(a.rows).toEqual([{ title: 'A task' }])
    expect(b.rows).toEqual([{ title: 'B task' }])
  })

  it('a password-only session (aal1) can read and write nothing', async () => {
    await insertTask()
    const A1 = { user: USER_A, aal: 'aal1' as const }
    expect((await as(db, A1, () => q('select * from tasks'))).rows).toEqual([])
    await expect(as(db, A1, () => q(`insert into tasks (id, title) values ($1, 'x')`, [uuid()]))).rejects.toThrow(/row-level security/)
  })

  it('anonymous requests see nothing and cannot write', async () => {
    await insertTask()
    await expect(as(db, {}, () => q('select * from tasks'))).rejects.toThrow(/permission denied/)
    await expect(as(db, {}, () => q(`insert into tasks (id, title) values ($1, 'x')`, [uuid()]))).rejects.toThrow(/permission denied/)
  })

  it("cannot write a row as someone else, or edit someone else's row", async () => {
    await expect(as(db, A2, () => q(`insert into tasks (id, owner, title) values ($1, $2, 'spoof')`, [uuid(), USER_B]))).rejects.toThrow(/row-level security/)
    const bTask = await insertTask(B2)
    const res = await as(db, A2, () => q(`update tasks set title = 'hijack' where id = $1`, [bTask]))
    expect(res.affectedRows).toBe(0)
  })

  it('ownership cannot be moved by an update', async () => {
    const id = await insertTask()
    await as(db, A2, () => q(`update tasks set owner = $1 where id = $2`, [USER_B, id])).catch(() => undefined)
    const row = await q('select owner from tasks where id = $1', [id])
    expect(row.rows[0].owner).toBe(USER_A)
  })

  it('API users get no TRUNCATE or other blanket privileges', async () => {
    const res = await q(`select table_name, privilege_type from information_schema.role_table_grants
      where grantee in ('anon', 'authenticated') and table_schema = 'public'
        and privilege_type not in ('SELECT', 'INSERT', 'UPDATE')`)
    // Deliberate deletes only, all RLS-scoped to your own rows at aal2:
    // replacing your own recovery codes, purging a project created in error
    // together with its experiments, deleting an archived protocol for good,
    // removing a device from the notification list, taking quiet records out
    // of the cloud once the Mac folder holds them (offloading), and — since
    // V2.29.0 — "delete for good" in Settings → Archive for the repository
    // records. Runs and their entries can only leave once the run is closed
    // (tested below); a tube's history and the settings never can.
    expect(new Set(res.rows.map((r) => `${r.table_name}:${r.privilege_type}`))).toEqual(
      new Set([
        'mfa_recovery_codes:DELETE',
        'projects:DELETE',
        'experiments:DELETE',
        'protocol_versions:DELETE',
        'devices:DELETE',
        ...['tasks', 'calendar_events', 'notes', 'culture_lines', 'culture_log', 'attachments', 'runs', 'run_entries'].map((t) => `${t}:DELETE`),
        ...['recipes', 'reagents', 'reagent_lots', 'plasmids', 'primers', 'instruments', 'storage_units', 'sample_boxes', 'samples'].map((t) => `${t}:DELETE`),
      ]),
    )
  })

  it('notes are private, need two factors, and only their owner can take one out of the cloud', async () => {
    const mine = crypto.randomUUID()
    await as(db, A2, () => q(`insert into notes (id, title, tags) values ($1, 'Gel ran short', '{gel}')`, [mine]))
    expect((await as(db, B2, () => q('select title from notes'))).rows).toEqual([])
    await expect(as(db, { user: USER_A, aal: 'aal1' }, () => q(`insert into notes (id, title) values ($1, 'x')`, [crypto.randomUUID()]))).rejects.toThrow(/row-level security/)
    // Retiring one is an update, which is how every other kind is deleted too.
    const retired = await as(db, A2, () => q(`update notes set deleted_at = now() where id = $1`, [mine]))
    expect(retired.affectedRows).toBe(1)
    // Offloading removes the row from the cloud; nobody else can.
    expect((await as(db, B2, () => q(`delete from notes where id = $1`, [mine]))).affectedRows).toBe(0)
    expect((await as(db, A2, () => q(`delete from notes where id = $1`, [mine]))).affectedRows).toBe(1)
  })

  it('an attachment record is private and its kind is checked', async () => {
    const id = crypto.randomUUID()
    await as(db, A2, () =>
      q(`insert into attachments (id, experiment_ref, file_name, kind) values ($1, $2, '0001-20261130-001-blot.png', 'blot')`, [id, crypto.randomUUID()]),
    )
    expect((await as(db, B2, () => q('select file_name from attachments'))).rows).toEqual([])
    await expect(
      as(db, A2, () => q(`insert into attachments (id, experiment_ref, file_name, kind) values ($1, $2, 'x.png', 'executable')`, [crypto.randomUUID(), crypto.randomUUID()])),
    ).rejects.toThrow(/check constraint|violates/)
    // Attachments no longer sync: the Mac removes the old cloud rows, only its own.
    expect((await as(db, B2, () => q(`delete from attachments where id = $1`, [id]))).affectedRows).toBe(0)
    expect((await as(db, A2, () => q(`delete from attachments where id = $1`, [id]))).affectedRows).toBe(1)
  })

  it('a project can be purged, but only your own, and only at aal2', async () => {
    const mine = uuid()
    await as(db, A2, () => q(`insert into projects (id, code, name) values ($1, '1', 'Made by mistake')`, [mine]))
    const theirs = uuid()
    await as(db, B2, () => q(`insert into projects (id, code, name) values ($1, '1', 'Theirs')`, [theirs]))

    // Someone else's project is invisible, so the delete touches nothing.
    const other = await as(db, A2, () => q(`delete from projects where id = $1`, [theirs]))
    expect(other.affectedRows).toBe(0)

    // A single factor is not enough: the restrictive aal2 policy blocks it.
    const weak = await as(db, { user: USER_A, aal: 'aal1' }, () => q(`delete from projects where id = $1`, [mine])).catch(() => ({ affectedRows: 0 }))
    expect(weak.affectedRows).toBe(0)

    const gone = await as(db, A2, () => q(`delete from projects where id = $1`, [mine]))
    expect(gone.affectedRows).toBe(1)
    expect((await q('select id from projects where id = $1', [mine])).rows).toEqual([])
  })

  it('a run, and its entries, can only leave the cloud once the run is closed', async () => {
    const version = await lockedVersion()
    const runId = uuid()
    await as(db, A2, () => q(`insert into runs (id, protocol_version_id, protocol_snapshot, started_at) values ($1, $2, '{}', now())`, [runId, version]))
    await as(db, A2, () => q(`insert into run_entries (id, run_id, kind, recorded_at) values ($1, $2, 'note', now())`, [uuid(), runId]))
    // Open: nothing goes.
    expect((await as(db, A2, () => q(`delete from run_entries where run_id = $1`, [runId]))).affectedRows).toBe(0)
    expect((await as(db, A2, () => q(`delete from runs where id = $1`, [runId]))).affectedRows).toBe(0)
    await as(db, A2, () => q(`update runs set status = 'finished', finished_at = now() where id = $1`, [runId]))
    // Someone else's: nothing goes.
    expect((await as(db, B2, () => q(`delete from runs where id = $1`, [runId]))).affectedRows).toBe(0)
    // Closed and your own: the folder keeps it, the cloud can let it go.
    expect((await as(db, A2, () => q(`delete from run_entries where run_id = $1`, [runId]))).affectedRows).toBe(1)
    expect((await as(db, A2, () => q(`delete from runs where id = $1`, [runId]))).affectedRows).toBe(1)
  })

  it('the keep-alive can ask the clock and nothing else', async () => {
    // Supabase pauses a quiet Free Plan project, so a scheduled job calls
    // public.ping() a few times a week. It must be the only thing anon can run.
    const t = await q('select public.ping() as now')
    expect(t.rows[0].now).toBeTruthy()

    const granted = await q(`select p.proname from pg_proc p
      join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and has_function_privilege('anon', p.oid, 'execute')`)
    // ping is the only function written to be called from outside. Trigger
    // functions and the RLS helpers are closed to anon (least-privilege migration).
    expect(granted.rows.map((r) => r.proname).sort()).toEqual(['ping'])

    // It reads no table, so it can leak nothing even if the key is public.
    const src = await q(`select prosrc from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = 'ping'`)
    expect(String(src.rows[0].prosrc).toLowerCase()).not.toMatch(/\bfrom\s+\w/)
  })

  it('signed-in users can call only what their policies and the app need', async () => {
    const granted = await q(`select p.proname from pg_proc p
      join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and has_function_privilege('authenticated', p.oid, 'execute')`)
    // storage_usage is new in V2.30.0: it counts only your own rows, because
    // it runs as the caller and row level security still applies.
    // The labs functions (V2.32.0) check who is asking themselves; that nobody
    // but an admin gets anywhere with admin_… is in labsSchema.test.ts.
    const labs = [
      ...['admin_cancel_invitation', 'admin_invite', 'admin_move', 'admin_overview', 'admin_reset', 'admin_save_lab', 'admin_set_active', 'admin_set_admin'],
      ...['can_run_version', 'is_admin', 'lab_asked', 'lab_can_edit', 'lab_state', 'my_lab', 'require_admin', 'require_mfa', 'set_lab_auto', 'share_with_lab'],
    ]
    // Sharing (V2.34.0): each works for the person asking only; sharingSchema.test.ts.
    const sharing = ['share_answer', 'share_copied', 'share_payload', 'share_send', 'share_set', 'share_state', 'share_stop', 'shared_asked']
    // Working together (V2.35.0): togetherSchema.test.ts.
    const together = ['admin_hand_over', 'admin_handover_preview', 'together_state', 'witness_answer', 'witness_ask', 'witness_record', 'witness_withdraw']
    expect(granted.rows.map((r) => r.proname).sort()).toEqual(['can_read', 'is_aal2', 'ping', 'replace_recovery_codes', 'storage_usage', ...labs, ...sharing, ...together].sort())
  })

  it('triggers still fire after their functions were closed to the API roles', async () => {
    // Supabase's auth server inserts users as its own role, not as a superuser.
    await db.exec(`do $$ begin create role auth_admin_test nologin; exception when duplicate_object then null; end $$;
      grant usage on schema auth to auth_admin_test; grant insert on auth.users to auth_admin_test`)
    const id = uuid()
    await db.exec('set role auth_admin_test')
    try {
      await db.query(`insert into auth.users (id, email) values ($1, 'c@x.org')`, [id])
    } finally {
      await db.exec('reset role')
    }
    expect((await q('select id from profiles where id = $1', [id])).rows).toHaveLength(1)
    await insertTask() // sync_row_defaults still runs for an API user
  })

  it('a table or function added later is closed to the API until a migration opens it', async () => {
    await db.exec(`create table if not exists public.added_later (id int); create or replace function public.added_later_fn() returns int language sql as 'select 1'`)
    try {
      const t = await q(`select privilege_type from information_schema.role_table_grants
        where table_name = 'added_later' and grantee in ('anon', 'authenticated')`)
      expect(t.rows).toEqual([])
      const f = await q(`select has_function_privilege('anon', 'public.added_later_fn()', 'execute') as anon,
        has_function_privilege('authenticated', 'public.added_later_fn()', 'execute') as authd`)
      expect(f.rows[0]).toEqual({ anon: false, authd: false })
    } finally {
      await db.exec('drop table public.added_later; drop function public.added_later_fn()')
    }
  })

  it('every data table has RLS switched on', async () => {
    const res = await q(`select relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity`)
    expect(res.rows).toEqual([])
  })

  it('reads go through can_read(), ready for sharing later', async () => {
    const policies = await q(`select tablename, qual from pg_policies where cmd = 'SELECT' and policyname not like '%: read lab' and policyname not like '%: read shared%' and tablename in
      ('projects','protocol_versions','runs','run_entries','calendar_events','tasks')`)
    expect(policies.rows).toHaveLength(6)
    for (const p of policies.rows) expect(String(p.qual)).toContain('can_read(owner)')
    // The only other way to see a row: it is in your lab's library, and the request asked for the lab's.
    const lab = await q(`select qual from pg_policies where policyname like '%: read lab'`)
    expect(lab.rows).toHaveLength(9)
    for (const p of lab.rows) expect(String(p.qual)).toMatch(/lab_id = \( SELECT (public\.)?lab_asked\(\)/)
    // Or somebody shared it with you, and the request asked for that (V2.34.0).
    const shared = await q(`select qual from pg_policies where policyname like '%: read shared%'`)
    expect(shared.rows).toHaveLength(11)
    for (const p of shared.rows) expect(String(p.qual)).toMatch(/= ANY \(+ ?SELECT (public\.)?shared_asked\(/)
  })
})

describe('sync columns', () => {
  it('updated_at is set by the server and moves forward on update', async () => {
    const id = uuid()
    await as(db, A2, () => q(`insert into tasks (id, title, updated_at) values ($1, 'x', '2000-01-01')`, [id]))
    const first = (await q('select updated_at from tasks where id = $1', [id])).rows[0].updated_at as Date
    expect(first.getFullYear()).toBeGreaterThan(2000)
    await as(db, A2, () => q(`update tasks set done = true where id = $1`, [id]))
    const second = (await q('select updated_at from tasks where id = $1', [id])).rows[0].updated_at as Date
    expect(second.getTime()).toBeGreaterThanOrEqual(first.getTime())
  })

  it('rows are soft-deleted; only their owner can remove one from the cloud', async () => {
    const id = await insertTask()
    expect((await as(db, B2, () => q('delete from tasks where id = $1', [id]))).affectedRows).toBe(0)
    await as(db, A2, () => q('update tasks set deleted_at = now() where id = $1', [id]))
    expect((await as(db, A2, () => q('select deleted_at from tasks'))).rows[0].deleted_at).not.toBeNull()
  })
})

describe('immutable records', () => {
  it('a locked protocol version cannot be edited', async () => {
    const id = await lockedVersion()
    await expect(as(db, A2, () => q(`update protocol_versions set modules = '[]' where id = $1`, [id]))).rejects.toThrow(/locked/)
    await expect(as(db, A2, () => q(`update protocol_versions set locked = false where id = $1`, [id]))).rejects.toThrow(/locked/)
    // Retiring it from the phone's view is allowed.
    await as(db, A2, () => q(`update protocol_versions set deleted_at = now() where id = $1`, [id]))
  })

  it('a locked version can be archived and restored; the lock does not cover filing', async () => {
    const id = await lockedVersion()
    await as(db, A2, () => q(`update protocol_versions set archived_at = now() where id = $1`, [id]))
    expect((await q('select archived_at from protocol_versions where id = $1', [id])).rows[0].archived_at).not.toBeNull()
    await as(db, A2, () => q(`update protocol_versions set archived_at = null where id = $1`, [id]))
    expect((await q('select archived_at from protocol_versions where id = $1', [id])).rows[0].archived_at).toBeNull()
  })

  it('an archived protocol can be deleted for good, unless a run started from it', async () => {
    const free = await lockedVersion()
    const gone = await as(db, A2, () => q(`delete from protocol_versions where id = $1`, [free]))
    expect(gone.affectedRows).toBe(1)

    const used = await lockedVersion()
    await as(db, A2, () => q(`insert into runs (id, protocol_version_id, protocol_snapshot, started_at) values ($1, $2, '{}', now())`, [uuid(), used]))
    // The run points at it, so Postgres keeps it; the app retires it instead.
    await expect(as(db, A2, () => q(`delete from protocol_versions where id = $1`, [used]))).rejects.toThrow(/foreign key/)

    const theirs = await lockedVersion(B2)
    const other = await as(db, A2, () => q(`delete from protocol_versions where id = $1`, [theirs]))
    expect(other.affectedRows).toBe(0)
  })

  it('a draft protocol version can be edited until locked', async () => {
    const id = uuid()
    await as(db, A2, () => q(`insert into protocol_versions (id, template_id, version_no, name) values ($1, $2, 1, 'Draft')`, [id, uuid()]))
    await as(db, A2, () => q(`update protocol_versions set name = 'Draft 2', locked = true where id = $1`, [id]))
    await expect(as(db, A2, () => q(`update protocol_versions set name = 'Draft 3' where id = $1`, [id]))).rejects.toThrow(/locked/)
  })

  it("a run's protocol snapshot is frozen; status can still move on", async () => {
    const version = await lockedVersion()
    const run = uuid()
    await as(db, A2, () =>
      q(`insert into runs (id, protocol_version_id, protocol_snapshot, started_at) values ($1, $2, '{"name":"Sorbitol sync"}', now())`, [run, version]),
    )
    await expect(as(db, A2, () => q(`update runs set protocol_snapshot = '{"name":"edited"}' where id = $1`, [run]))).rejects.toThrow(/immutable/)
    await expect(as(db, A2, () => q(`update runs set started_at = now() - interval '1 day' where id = $1`, [run]))).rejects.toThrow(/immutable/)
    await as(db, A2, () => q(`update runs set status = 'finished', finished_at = now() where id = $1`, [run]))
    await expect(as(db, A2, () => q(`update runs set status = 'running' where id = $1`, [run]))).rejects.toThrow(/closed/)
  })

  it('a run must start from a locked version', async () => {
    const draft = uuid()
    await as(db, A2, () => q(`insert into protocol_versions (id, template_id, version_no, name) values ($1, $2, 1, 'Draft')`, [draft, uuid()]))
    await expect(
      as(db, A2, () => q(`insert into runs (id, protocol_version_id, protocol_snapshot, started_at) values ($1, $2, '{}', now())`, [uuid(), draft])),
    ).rejects.toThrow(/locked protocol version/)
  })

  it('run entries are append-only', async () => {
    const run = uuid()
    const entry = uuid()
    await as(db, A2, () => q(`insert into runs (id, protocol_snapshot, started_at) values ($1, '{}', now())`, [run]))
    await as(db, A2, () => q(`insert into run_entries (id, run_id, kind, body, recorded_at) values ($1, $2, 'deviation', '{"text":"spun 6 min"}', now())`, [entry, run]))
    await expect(as(db, A2, () => q(`update run_entries set body = '{}' where id = $1`, [entry]))).rejects.toThrow(/permission denied/)
    // The run is still open, so its entries stay put.
    expect((await as(db, A2, () => q('delete from run_entries where id = $1', [entry]))).affectedRows).toBe(0)
    // Until V2.32.0 B could hang an entry of their own on A's run; A never saw it.
    await expect(
      as(db, B2, () => q(`insert into run_entries (id, run_id, kind, recorded_at) values ($1, $2, 'note', now())`, [uuid(), run])),
    ).rejects.toThrow(/row-level security/)
    expect((await as(db, A2, () => q('select count(*)::int as n from run_entries'))).rows[0].n).toBe(1)
  })
})

describe('experiments (step 1 migration)', () => {
  it('are private to their owner and need MFA', async () => {
    const x = uuid()
    await as(db, A2, () => q(`insert into experiments (id, project_id, code, name) values ($1, $2, '1-1', 'Sync 3D7')`, [x, uuid()]))
    expect((await as(db, B2, () => q('select * from experiments'))).rows).toEqual([])
    expect((await as(db, { user: USER_A, aal: 'aal1' }, () => q('select * from experiments'))).rows).toEqual([])
    const [row] = (await as(db, A2, () => q('select status, owner from experiments'))).rows
    expect(row).toEqual({ status: 'planned', owner: USER_A })
  })

  it('reject an unknown status', async () => {
    await expect(as(db, A2, () => q(`insert into experiments (id, project_id, name, status) values ($1, $2, 'x', 'maybe')`, [uuid(), uuid()]))).rejects.toThrow(/check/)
  })

  it('projects can sit under a parent project', async () => {
    const parent = uuid()
    await as(db, A2, () => q(`insert into projects (id, code, name) values ($1, '1', 'P')`, [parent]))
    await as(db, A2, () => q(`insert into projects (id, code, name, parent_id) values ($1, '1.1', 'Sub', $2)`, [uuid(), parent]))
    expect((await as(db, A2, () => q('select code from projects where parent_id = $1', [parent]))).rows).toEqual([{ code: '1.1' }])
  })

  it('projects have notes', async () => {
    await as(db, A2, () => q(`insert into projects (id, name, notes) values ($1, 'P', 'hello')`, [uuid()]))
    expect((await as(db, A2, () => q('select notes from projects'))).rows).toEqual([{ notes: 'hello' }])
  })

  it('a locked version can still be refiled (folder, tags) and retired', async () => {
    const id = await lockedVersion()
    await as(db, A2, () => q(`update protocol_versions set folder = 'Culture', tags = '{sync}', deleted_at = now() where id = $1`, [id]))
    const [row] = (await q('select folder, tags from protocol_versions where id = $1', [id])).rows
    expect(row).toEqual({ folder: 'Culture', tags: ['sync'] })
  })

  it('the migration can be run twice without failing', async () => {
    const { readFileSync } = await import('node:fs')
    const { join } = await import('node:path')
    await db.exec(readFileSync(join(__dirname, '../../supabase/migrations/20261129120000_experiments.sql'), 'utf8'))
  })
})

describe('recovery codes', () => {
  const hashes = (n: number, seed = 'a') => Array.from({ length: n }, (_, i) => (seed + i.toString(16)).padEnd(64, '0').slice(0, 64))

  it('can be replaced only in an aal2 session', async () => {
    await expect(as(db, { user: USER_A, aal: 'aal1' }, () => q('select replace_recovery_codes($1)', [hashes(10)]))).rejects.toThrow(/row-level security/)
    const res = await as(db, A2, () => q('select replace_recovery_codes($1) as n', [hashes(10)]))
    expect(res.rows[0].n).toBe(10)
    await as(db, A2, () => q('select replace_recovery_codes($1)', [hashes(10, 'b')]))
    expect((await q('select count(*)::int as n from mfa_recovery_codes')).rows[0].n).toBe(10)
  })

  it('refuses fewer than 8 codes and anything that is not a hash', async () => {
    await expect(as(db, A2, () => q('select replace_recovery_codes($1)', [hashes(3)]))).rejects.toThrow(/at least 8/)
    await expect(as(db, A2, () => q('select replace_recovery_codes($1)', [Array(10).fill('ABCDE-FGHIJ')]))).rejects.toThrow(/check constraint/)
  })

  it('users cannot read hashes or mark codes used themselves', async () => {
    await as(db, A2, () => q('select replace_recovery_codes($1)', [hashes(10)]))
    await expect(as(db, A2, () => q('select code_hash from mfa_recovery_codes'))).rejects.toThrow(/permission denied/)
    await expect(as(db, A2, () => q('update mfa_recovery_codes set used_at = null'))).rejects.toThrow(/permission denied/)
    expect((await as(db, B2, () => q('select count(*)::int as n from mfa_recovery_codes'))).rows[0].n).toBe(0)
  })
})
