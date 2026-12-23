import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { beforeEach, describe, expect, it } from 'vitest'
import { as, freshDb, USER_A, USER_B, type Db } from './pg'

// Sharing (V2.34.0): the owner (A), the person it is shared with (B) and a
// stranger (C), against the real schema and its policies. Whatever B gains,
// C must fail every time.

const USER_C = '00000000-0000-4000-8000-00000000000c'
const id = (n: number) => `30000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const TEMPLATE = id(100)
const PRIVATE = id(200)

let db: Db

type R = Record<string, unknown>
const q = async (sql: string, params: unknown[] = []) => (await db.query<R>(sql, params)).rows
const me = (user: string, sql: string, params: unknown[] = []) => as(db, { user }, () => q(sql, params))
/** As a person asking for what others shared too. */
async function shared(user: string, sql: string, params: unknown[] = []) {
  await q(`select set_config('request.headers', '{"x-axolotl-scope":"shared"}', false)`)
  try {
    return await as(db, { user }, () => q(sql, params))
  } finally {
    await q(`select set_config('request.headers', '', false)`)
  }
}
/** The way the app saves: insert, or update when it is there. */
const save = (user: string, table: string, row: R) => {
  const cols = Object.keys(row)
  return shared(
    user,
    `insert into ${table} (${cols.join(', ')}) select ${cols.join(', ')} from jsonb_populate_record(null::${table}, $1::jsonb)
     on conflict (id) do update set (${cols.join(', ')}) = row(${cols.map((c) => `excluded.${c}`).join(', ')}) returning *`,
    [JSON.stringify(row)],
  )
}

interface State {
  with_me: { id: string; kind: string; item: string | null; number: number | null; state: string; title: string }[]
  by_me: { id: string; state: string }[]
  edit: Record<string, string[]>
  kinds: Record<string, { n: number; sig: string }>
}
const state = async (user: string) => (await me(user, 'select share_state() as s'))[0].s as State
const send = async (from: string, to: string, kind: string, item: string | null, mode = 'collaborate', payload: unknown = null) =>
  Number((await me(from, `select share_send($1, $2, $3, $4, $5, $6) as n`, [[to], kind, item, 'A title', mode, payload && JSON.stringify(payload)]))[0].n)
async function accept(user: string, into: string | null = null) {
  const s = (await state(user)).with_me.find((x) => x.state === 'pending')!
  await me(user, `select share_answer($1, true, $2)`, [s.id, into])
  return s.id
}

beforeEach(async () => {
  db = await freshDb()
  await db.exec(`insert into auth.users (id, email) values ('${USER_C}', 'c@x.org')`)
  await me(USER_A, `insert into projects (id, code, name) values ($1, '0001', 'Knock-outs'), ($2, '0002', 'Private')`, [id(1), id(2)])
  await me(USER_A, `insert into projects (id, code, name, parent_id) values ($1, '0001-0001', 'Sub', $2)`, [id(3), id(1)])
  await me(USER_A, `insert into plasmids (id, name) values ($1, 'pUsed'), ($2, 'pPrivate')`, [id(50), id(51)])
  await me(USER_A, `insert into primers (id, name, sequence) values ($1, 'fwd', 'ACGT')`, [id(60)])
  await me(USER_A, `insert into protocol_versions (id, template_id, version_no, name, locked, modules) values ($1, $2, 1, 'PCR', true, $3), ($4, $5, 1, 'Secret', true, '[]')`, [
    id(101),
    TEMPLATE,
    JSON.stringify([{ id: 's', type: 'sequence', plasmidId: id(50) }, { id: 'p', type: 'pcr', forwardPrimerId: id(60) }]),
    id(201),
    PRIVATE,
  ])
  await me(USER_A, `insert into experiments (id, project_id, code, name, protocol_template_id, settings) values ($1, $2, '0001-0001-0001', 'In sub', $3, '{}'), ($4, $5, '0002-0000-0001', 'Private', null, '{}')`, [id(10), id(3), TEMPLATE, id(11), id(2)])
  await me(USER_A, `insert into runs (id, experiment_ref, protocol_snapshot, started_at) values ($1, $2, '{}', now())`, [id(20), id(10)])
  await me(USER_A, `insert into run_entries (id, run_id, kind, recorded_at) values ($1, $2, 'note', now())`, [id(21), id(20)])
  await me(USER_A, `insert into notes (id, title, project_id) values ($1, 'In project', $2), ($3, 'Loose', null)`, [id(30), id(3), id(31)])
  await me(USER_A, `insert into calendar_events (id, title, starts_at) values ($1, 'Holiday', now())`, [id(40)])
})

const TABLES = ['projects', 'experiments', 'protocol_versions', 'plasmids', 'primers', 'runs', 'run_entries', 'notes', 'tasks', 'calendar_events']
const sees = async (user: string) => Object.fromEntries(await Promise.all(TABLES.map(async (t) => [t, 0] as const)).then(async (e) => {
  for (const x of e) (x as [string, number])[1] = (await shared(user, `select id from ${x[0]}`)).length
  return e.filter((x) => x[1])
}))

describe('who sees what', () => {
  it('a shared project brings everything in it, and nothing beside it', async () => {
    await send(USER_A, USER_B, 'project', id(1))
    expect(await sees(USER_B)).toEqual({})
    await accept(USER_B)
    expect(await sees(USER_B)).toEqual({ projects: 2, experiments: 1, protocol_versions: 1, plasmids: 1, primers: 1, runs: 1, run_entries: 1, notes: 1 })
    expect(await sees(USER_C)).toEqual({})
    // An app that does not ask for shared things never gets any.
    for (const t of TABLES) expect(await me(USER_B, `select id from ${t}`)).toHaveLength(0)
  })

  it('an experiment brings its runs, and its protocol to read only', async () => {
    await send(USER_A, USER_B, 'experiment', id(10))
    await accept(USER_B)
    expect(await sees(USER_B)).toEqual({ experiments: 1, protocol_versions: 1, plasmids: 1, primers: 1, runs: 1, run_entries: 1 })
    expect((await state(USER_B)).edit).toEqual({ projects: [], experiments: [id(10)], protocol_versions: [] })
    expect(await shared(USER_B, `update protocol_versions set name = 'x' returning id`)).toHaveLength(0)
    expect(await sees(USER_C)).toEqual({})
  })

  it('a calendar is shared whole and to look at', async () => {
    await send(USER_A, USER_B, 'calendar', null)
    await accept(USER_B)
    expect(await sees(USER_B)).toEqual({ calendar_events: 1 })
    expect(await shared(USER_B, `update calendar_events set title = 'x' returning id`)).toHaveLength(0)
    expect(await sees(USER_C)).toEqual({})
  })

  it('stops at once, from either side', async () => {
    for (const who of [USER_A, USER_B]) {
      await send(USER_A, USER_B, 'project', id(1))
      const share = await accept(USER_B)
      await me(USER_C, `select share_stop($1)`, [share])
      expect((await sees(USER_B)).projects).toBe(2)
      await me(who, `select share_stop($1)`, [share])
      expect(await sees(USER_B)).toEqual({})
      expect(await shared(USER_B, `update experiments set name = 'x' returning id`)).toHaveLength(0)
    }
  })

  it('says only the title until it is accepted', async () => {
    await send(USER_A, USER_B, 'protocol', TEMPLATE)
    expect((await state(USER_B)).with_me[0]).toMatchObject({ title: 'A title', item: null, state: 'pending' })
    expect((await state(USER_C)).with_me).toEqual([])
    await expect(me(USER_B, 'select * from shares')).rejects.toThrow(/permission denied/)
  })
})

describe('working on the same thing', () => {
  it('an experiment is changed by both, and stays its owner\'s in every way that matters', async () => {
    await send(USER_A, USER_B, 'project', id(1))
    await accept(USER_B)
    const [x] = await save(USER_B, 'experiments', { id: id(10), project_id: id(2), code: '9', name: 'Renamed', protocol_template_id: TEMPLATE, settings: {}, signed_at: '2026-01-01T00:00:00Z', deleted_at: '2026-01-01T00:00:00Z', corrections: [], results: 'seen' })
    expect(x).toMatchObject({ owner: USER_A, project_id: id(3), code: '0001-0001-0001', name: 'Renamed', results: 'seen', signed_at: null, deleted_at: null, changed_by: USER_B })
    expect(await me(USER_A, `select name from experiments where id = $1`, [id(10)])).toEqual([{ name: 'Renamed' }])
    await expect(save(USER_C, 'experiments', { id: id(10), project_id: id(3), name: 'Stolen' })).rejects.toThrow()
    await expect(save(USER_B, 'experiments', { id: id(11), project_id: id(2), name: 'Stolen' })).rejects.toThrow()
  })

  it('a new experiment in a shared project belongs to the project\'s owner, and who made it may delete it', async () => {
    await send(USER_A, USER_B, 'project', id(1))
    await accept(USER_B)
    const row = { id: id(12), project_id: id(3), code: '0001-0001-0002', name: 'From B', settings: {}, corrections: [], results: '' }
    expect((await save(USER_B, 'experiments', row))[0]).toMatchObject({ owner: USER_A, added_by: USER_B })
    expect((await save(USER_B, 'experiments', { ...row, deleted_at: '2026-01-01T00:00:00Z' }))[0].deleted_at).not.toBeNull()
    // Without the share it is simply a row of C's own, that nobody else sees.
    expect((await save(USER_C, 'experiments', { ...row, id: id(13) }))[0]).toMatchObject({ owner: USER_C })
  })

  it('a new version of a shared protocol joins it, with who saved it', async () => {
    await send(USER_A, USER_B, 'protocol', TEMPLATE)
    await accept(USER_B)
    const v = { template_id: TEMPLATE, version_no: 2, name: 'PCR', modules: [], locked: false, tags: [], schema_version: 1 }
    expect((await save(USER_B, 'protocol_versions', { ...v, id: id(102) }))[0]).toMatchObject({ owner: USER_A, version_no: 2, added_by: USER_B, changed_by: USER_B })
    // The owner made a version 2 as well, offline: it becomes version 3.
    expect((await save(USER_A, 'protocol_versions', { ...v, id: id(103) }))[0]).toMatchObject({ owner: USER_A, version_no: 3 })
    await expect(save(USER_B, 'protocol_versions', { ...v, id: id(101), version_no: 1, name: 'Changed', locked: true })).rejects.toThrow(/locked/)
    await expect(shared(USER_B, `delete from protocol_versions where template_id = $1 returning id`, [TEMPLATE]).then((r) => r.length || Promise.reject(new Error('none')))).rejects.toThrow()
  })

  it('may be run by the person it is shared with, and not by a stranger', async () => {
    const run = (u: string, n: number) => me(u, `insert into runs (id, protocol_version_id, protocol_snapshot, started_at) values ($1, $2, '{}', now())`, [id(n), id(101)])
    await expect(run(USER_B, 70)).rejects.toThrow(/locked protocol version/)
    await send(USER_A, USER_B, 'protocol', TEMPLATE)
    await accept(USER_B)
    await run(USER_B, 70)
    await expect(run(USER_C, 71)).rejects.toThrow(/locked protocol version/)
  })

  it('cannot be used to reach the rest: pointing at a private item is refused', async () => {
    await send(USER_A, USER_B, 'project', id(1))
    await accept(USER_B)
    const x = { id: id(10), project_id: id(3), name: 'In sub', corrections: [], results: '' }
    await expect(save(USER_B, 'experiments', { ...x, protocol_template_id: PRIVATE, settings: {} })).rejects.toThrow(/not shared with you/)
    await expect(save(USER_B, 'experiments', { ...x, protocol_template_id: null, settings: { blocks: [{ templateId: PRIVATE }] } })).rejects.toThrow(/not shared with you/)
    const v = { template_id: TEMPLATE, version_no: 2, name: 'PCR', locked: false, tags: [], schema_version: 1 }
    await expect(save(USER_B, 'protocol_versions', { ...v, id: id(102), modules: [{ plasmidId: id(51) }] })).rejects.toThrow(/not shared with you/)
    await save(USER_B, 'protocol_versions', { ...v, id: id(102), modules: [{ plasmidId: id(50) }] })
    await expect(save(USER_B, 'protocol_versions', { ...v, id: id(102), modules: [{ plasmidId: id(51) }] })).rejects.toThrow(/not shared with you/)
    expect((await sees(USER_B)).plasmids).toBe(1)
  })

  it('a signed experiment stays signed, and only its owner corrects it', async () => {
    await me(USER_A, `update experiments set signed_at = now(), signed_by = 'A' where id = $1`, [id(10)])
    await send(USER_A, USER_B, 'project', id(1))
    await accept(USER_B)
    await expect(shared(USER_B, `update experiments set name = 'x' where id = $1`, [id(10)])).rejects.toThrow(/signed/)
    const fix = JSON.stringify([{ at: 'now', author: 'B', reason: 'r', text: 't' }])
    await shared(USER_B, `update experiments set corrections = $2 where id = $1`, [id(10), fix])
    expect((await me(USER_A, `select corrections from experiments where id = $1`, [id(10)]))[0].corrections).toEqual([])
    await me(USER_A, `update experiments set corrections = $2 where id = $1`, [id(10), fix])
  })
})

describe('offers and answers', () => {
  it('only your own things can be collaborated on, and only the person asked can answer', async () => {
    await expect(send(USER_C, USER_B, 'project', id(1))).rejects.toThrow(/of your own/)
    expect(await send(USER_A, USER_A, 'project', id(1))).toBe(0)
    expect(await send(USER_A, USER_B, 'project', id(1))).toBe(1)
    expect(await send(USER_A, USER_B, 'project', id(1))).toBe(0) // still open
    const s = (await state(USER_B)).with_me[0].id
    await expect(me(USER_C, `select share_answer($1, true)`, [s])).rejects.toThrow(/waiting/)
    await expect(me(USER_A, `select share_answer($1, true)`, [s])).rejects.toThrow(/waiting/)
    await me(USER_B, `select share_answer($1, false)`, [s])
    expect(await sees(USER_B)).toEqual({})
    expect((await state(USER_A)).by_me[0].state).toBe('declined')
  })

  it('numbers shared projects, and never uses a number twice', async () => {
    await send(USER_A, USER_B, 'project', id(1))
    const first = await accept(USER_B)
    expect((await state(USER_B)).with_me[0].number).toBe(1)
    await me(USER_B, `select share_stop($1)`, [first])
    await send(USER_A, USER_B, 'project', id(2))
    await accept(USER_B)
    expect((await state(USER_B)).with_me[0].number).toBe(2)
  })

  it('a copy travels once, to one person', async () => {
    await send(USER_A, USER_B, 'protocol', TEMPLATE, 'copy', { protocol_versions: [] })
    const share = (await state(USER_B)).with_me[0].id
    const payload = async (u: string) => (await me(u, `select share_payload($1) as p`, [share]))[0].p
    expect(await payload(USER_B)).toBeNull()
    await accept(USER_B, id(99))
    expect(await payload(USER_B)).toEqual({ protocol_versions: [] })
    expect(await payload(USER_C)).toBeNull()
    expect(await sees(USER_B)).toEqual({}) // a copy opens nothing of A's
    await me(USER_A, `select share_stop($1)`, [share]) // accepted: no longer A's to take back
    expect(await payload(USER_B)).not.toBeNull()
    await me(USER_B, `select share_copied($1)`, [share])
    expect(await payload(USER_B)).toBeNull()
  })

  it('needs the second factor, and an account that is not deactivated', async () => {
    await expect(as(db, { user: USER_B, aal: 'aal1' }, () => q('select share_state()'))).rejects.toThrow(/second factor/)
    await send(USER_A, USER_B, 'project', id(1))
    await accept(USER_B)
    await q(`update profiles set deactivated_at = now() where id = $1`, [USER_B])
    expect(await sees(USER_B)).toEqual({})
  })

  it('an account that shares cannot be deleted from under the other person', async () => {
    await send(USER_A, USER_B, 'project', id(1))
    const share = await accept(USER_B)
    await expect(q(`delete from auth.users where id = $1`, [USER_A])).rejects.toThrow(/deactivate/)
    await me(USER_A, `select share_stop($1)`, [share])
    await q(`delete from auth.users where id = $1`, [USER_A])
  })

  it('does not count shared rows as your own use, and can be run twice', async () => {
    await send(USER_A, USER_B, 'project', id(1))
    await accept(USER_B)
    expect((await me(USER_B, `select sum(rows)::int as n from storage_usage()`))[0].n).toBe(0)
    await db.exec(readFileSync(join(__dirname, '../../supabase/migrations/20261223180000_sharing.sql'), 'utf8'))
    expect((await sees(USER_B)).projects).toBe(2)
  })
})
