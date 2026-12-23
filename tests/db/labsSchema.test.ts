import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { beforeEach, describe, expect, it } from 'vitest'
import { as, freshDb, USER_A, USER_B, type Db } from './pg'

// Labs (V2.32.0): an owner (A), a labmate (B), a stranger in another lab (C)
// and somebody in no lab (D), against the real schema and its policies.

const USER_C = '00000000-0000-4000-8000-00000000000c'
const USER_D = '00000000-0000-4000-8000-00000000000d'
const LAB1 = '10000000-0000-4000-8000-000000000001'
const LAB2 = '10000000-0000-4000-8000-000000000002'
const id = (n: number) => `20000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const HASH = 'a'.repeat(64)

let db: Db

type R = Record<string, unknown>
const q = async (sql: string, params: unknown[] = []) => (await db.query<R>(sql, params)).rows
/** As a person, the way every version of the app asks. */
const me = (user: string, sql: string, params: unknown[] = []) => as(db, { user }, () => q(sql, params))
/** As a person asking for the lab's items too. */
async function lab(user: string, sql: string, params: unknown[] = []) {
  await q(`select set_config('request.headers', '{"x-axolotl-scope":"lab"}', false)`)
  try {
    return await as(db, { user }, () => q(sql, params))
  } finally {
    await q(`select set_config('request.headers', '', false)`)
  }
}

const plasmid = (user: string, n: number, name = 'pTest') => me(user, `insert into plasmids (id, name) values ($1, $2)`, [id(n), name])
const share = (user: string, kind: string, ids: string[], on = true) => me(user, `select share_with_lab($1, $2, $3) as n`, [kind, ids, on])

beforeEach(async () => {
  db = await freshDb()
  await db.exec(`
    insert into auth.users (id, email) values ('${USER_C}', 'c@x.org'), ('${USER_D}', 'd@x.org');
    insert into admins values ('${USER_A}');
    insert into labs (id, name) values ('${LAB1}', 'Lab one'), ('${LAB2}', 'Lab two');
    insert into lab_members (user_id, lab_id) values ('${USER_A}', '${LAB1}'), ('${USER_B}', '${LAB1}'), ('${USER_C}', '${LAB2}')`)
})

describe('the lab library', () => {
  it('shows a shared item to the lab and to nobody else', async () => {
    await plasmid(USER_A, 1)
    expect(await lab(USER_B, 'select id from plasmids')).toHaveLength(0)
    await share(USER_A, 'plasmids', [id(1)])
    expect(await lab(USER_B, 'select id from plasmids')).toHaveLength(1)
    expect(await lab(USER_C, 'select id from plasmids')).toHaveLength(0)
    expect(await lab(USER_D, 'select id from plasmids')).toHaveLength(0)
    await share(USER_A, 'plasmids', [id(1)], false)
    expect(await lab(USER_B, 'select id from plasmids')).toHaveLength(0)
  })

  it('never hands a colleague\'s item to a request that did not ask for the lab', async () => {
    await plasmid(USER_A, 1)
    await share(USER_A, 'plasmids', [id(1)])
    expect(await me(USER_B, 'select id from plasmids')).toHaveLength(0)
    expect(await me(USER_B, `update plasmids set name = 'x' returning id`)).toHaveLength(0)
    const usage = await me(USER_B, `select rows from storage_usage() where kind = 'plasmids'`)
    expect(Number(usage[0].rows)).toBe(0)
  })

  it('needs the second factor', async () => {
    await expect(as(db, { user: USER_B, aal: 'aal1' }, () => q('select lab_state()'))).rejects.toThrow(/second factor/)
  })

  it('lets a labmate edit, keeps the owner, and records who changed it', async () => {
    await plasmid(USER_A, 1)
    await share(USER_A, 'plasmids', [id(1)])
    await lab(USER_B, `insert into plasmids (id, name) values ($1, 'renamed') on conflict (id) do update set name = excluded.name`, [id(1)])
    const [row] = await q('select owner, name, changed_by, added_by, lab_id from plasmids')
    expect(row).toMatchObject({ owner: USER_A, name: 'renamed', changed_by: USER_B, added_by: USER_A, lab_id: LAB1 })
  })

  it('keeps edits to the owner and admins when the lab says so', async () => {
    await db.exec(`update labs set edit_rule = 'adder'; insert into lab_members values ('${USER_D}', '${LAB1}')`)
    await plasmid(USER_B, 1)
    await share(USER_B, 'plasmids', [id(1)])
    expect(await lab(USER_D, `update plasmids set name = 'x' returning id`)).toHaveLength(0)
    expect(await lab(USER_A, `update plasmids set name = 'by admin' returning id`)).toHaveLength(1)
    expect(await me(USER_B, `update plasmids set name = 'mine' returning id`)).toHaveLength(1)
  })

  it('lets only whoever added it, or an admin, remove an item', async () => {
    await plasmid(USER_A, 1)
    await share(USER_A, 'plasmids', [id(1)])
    await expect(lab(USER_B, `update plasmids set deleted_at = now()`)).rejects.toThrow(/only the person who added/)
    expect(await lab(USER_B, `delete from plasmids returning id`)).toHaveLength(0)
    await plasmid(USER_B, 2)
    await share(USER_B, 'plasmids', [id(2)])
    expect(await lab(USER_A, `update plasmids set deleted_at = now() where id = $1 returning id`, [id(2)])).toHaveLength(1)
  })

  it('cannot be left or joined by saving a row', async () => {
    await plasmid(USER_A, 1)
    await share(USER_A, 'plasmids', [id(1)])
    await me(USER_A, `update plasmids set lab_id = null, added_by = null, name = 'old copy'`)
    expect((await q('select lab_id, added_by from plasmids'))[0]).toEqual({ lab_id: LAB1, added_by: USER_A })
    await me(USER_C, `insert into plasmids (id, name, lab_id) values ($1, 'planted', $2)`, [id(3), LAB1])
    expect((await q('select lab_id from plasmids where id = $1', [id(3)]))[0].lab_id).toBeNull()
  })

  it('will not let anybody write as somebody else', async () => {
    await expect(lab(USER_B, `insert into plasmids (id, name, owner) values ($1, 'x', $2)`, [id(4), USER_A])).rejects.toThrow(/row-level security/)
  })

  it('will not let anybody share what is not theirs', async () => {
    await plasmid(USER_A, 1)
    expect((await share(USER_B, 'plasmids', [id(1)]))[0].n).toBe(0)
    await share(USER_A, 'plasmids', [id(1)])
    expect((await share(USER_B, 'plasmids', [id(1)], false))[0].n).toBe(0)
    await expect(share(USER_D, 'plasmids', [])).rejects.toThrow(/not in a lab/)
    await expect(share(USER_A, 'runs', [])).rejects.toThrow(/cannot go into/)
  })

  it('lets an admin take out a colleague\'s item by name, and never by the lot', async () => {
    await plasmid(USER_B, 1)
    await share(USER_B, 'plasmids', [id(1)])
    expect((await share(USER_A, 'plasmids', [], false))[0].n).toBe(0)
    expect((await share(USER_A, 'plasmids', [id(1)], false))[0].n).toBe(1)
  })

  it('keeps lots with their reagent, whoever opens the bottle', async () => {
    await me(USER_A, `insert into reagents (id, name) values ($1, 'Tris')`, [id(1)])
    await me(USER_A, `insert into reagent_lots (id, reagent_id, lot_no) values ($1, $2, 'L1')`, [id(2), id(1)])
    await share(USER_A, 'reagents', [id(1)])
    expect(await lab(USER_B, 'select id from reagent_lots')).toHaveLength(1)
    await lab(USER_B, `insert into reagent_lots (id, reagent_id, lot_no) values ($1, $2, 'L2')`, [id(3), id(1)])
    expect((await q('select owner, lab_id, added_by from reagent_lots where id = $1', [id(3)]))[0]).toEqual({ owner: USER_A, lab_id: LAB1, added_by: USER_B })
    expect(await me(USER_A, 'select id from reagent_lots')).toHaveLength(2)
    await expect(lab(USER_C, `insert into reagent_lots (id, reagent_id, lot_no) values ($1, $2, 'L3')`, [id(4), id(1)])).rejects.toThrow()
    await share(USER_A, 'reagents', [id(1)], false)
    expect(await q('select id from reagent_lots where lab_id is not null')).toHaveLength(0)
  })

  it('adds a labmate\'s protocol version to the same protocol, with a free number', async () => {
    const v = (user: string, n: number, no: number, ask = lab) =>
      ask(user, `insert into protocol_versions (id, template_id, version_no, name, locked) values ($1, $2, $3, 'P', true) returning version_no`, [id(n), id(99), no])
    await v(USER_A, 1, 1, me)
    await share(USER_A, 'protocol_versions', [id(99)])
    await v(USER_B, 2, 2)
    expect((await v(USER_A, 3, 2, me))[0].version_no).toBe(3)
    expect(await q('select distinct owner, lab_id from protocol_versions')).toEqual([{ owner: USER_A, lab_id: LAB1 }])
  })

  it('lets a run start from the lab\'s protocol, not from a stranger\'s', async () => {
    await me(USER_A, `insert into protocol_versions (id, template_id, version_no, name, locked) values ($1, $2, 1, 'P', true)`, [id(1), id(99)])
    const run = (user: string, n: number) =>
      me(user, `insert into runs (id, protocol_version_id, protocol_snapshot, started_at) values ($1, $2, '{}', now())`, [id(n), id(1)])
    await expect(run(USER_B, 10)).rejects.toThrow(/locked protocol version/)
    await share(USER_A, 'protocol_versions', [id(99)])
    await run(USER_B, 11)
    await expect(run(USER_C, 12)).rejects.toThrow(/locked protocol version/)
  })

  it('adds new items by itself only for the kinds that were chosen', async () => {
    await me(USER_A, `select set_lab_auto('{plasmids}')`)
    await plasmid(USER_A, 1)
    await me(USER_A, `insert into primers (id, name, sequence) values ($1, 'f', 'ACGT')`, [id(2)])
    expect((await q('select lab_id from plasmids'))[0].lab_id).toBe(LAB1)
    expect((await q('select lab_id from primers'))[0].lab_id).toBeNull()
    await expect(me(USER_A, `select set_lab_auto('{runs}')`)).rejects.toThrow(/unknown kind/)
  })

  it('reports the lab, its people without addresses, and what changed', async () => {
    await plasmid(USER_A, 1)
    await share(USER_A, 'plasmids', [id(1)])
    const s = (await me(USER_B, 'select lab_state() as s'))[0].s as R & { kinds: Record<string, { n: number }>; people: R[] }
    expect(s).toMatchObject({ me: USER_B, admin: false, lab: { id: LAB1, name: 'Lab one' } })
    expect(s.kinds.plasmids.n).toBe(1)
    expect(s.people).toHaveLength(4)
    expect(JSON.stringify(s)).not.toContain('@')
    const d = (await me(USER_D, 'select lab_state() as s'))[0].s as R
    expect(d).toMatchObject({ lab: null, kinds: {} })
  })

  it('closes the library to a deactivated person', async () => {
    await plasmid(USER_A, 1)
    await share(USER_A, 'plasmids', [id(1)])
    await q(`update profiles set deactivated_at = now() where id = $1`, [USER_B])
    expect(await lab(USER_B, 'select id from plasmids')).toHaveLength(0)
  })

  it('keeps an account whose items the lab uses', async () => {
    await plasmid(USER_A, 1)
    await share(USER_A, 'plasmids', [id(1)])
    await expect(q('delete from auth.users where id = $1', [USER_A])).rejects.toThrow(/deactivate it instead/)
    await q('delete from auth.users where id = $1', [USER_D])
  })
})

describe('admins and invitations', () => {
  it('refuses everybody else, whatever they call', async () => {
    for (const call of [
      'admin_overview()', `admin_save_lab(null, 'x', 'everyone')`, `admin_move('${USER_B}', '${LAB2}')`, `admin_set_admin('${USER_B}', true)`, `admin_set_active('${USER_A}', false)`,
      `admin_invite('n@x.org', null, '${HASH}')`, `admin_reset('${USER_A}', '${HASH}', true)`, `admin_cancel_invitation('${LAB1}')`,
    ])
      await expect(me(USER_B, `select ${call}`), call).rejects.toThrow(/only an admin/)
    for (const t of ['labs', 'lab_members', 'admins', 'invitations'])
      await expect(me(USER_A, `select * from ${t}`), t).rejects.toThrow(/permission denied/)
    await expect(me(USER_A, `select claim_invitation('n@x.org', '${HASH}')`)).rejects.toThrow(/permission denied/)
    await expect(me(USER_B, `update profiles set deactivated_at = null`)).rejects.toThrow(/permission denied/)
  })

  it('lists people and moves them', async () => {
    await me(USER_A, `select admin_move('${USER_D}', '${LAB1}')`)
    const o = (await me(USER_A, 'select admin_overview() as o'))[0].o as { people: R[]; labs: R[] }
    expect(o.people.find((p) => p.id === USER_D)).toMatchObject({ email: 'd@x.org', lab: LAB1, admin: false })
    expect(o.labs).toHaveLength(2)
  })

  it('always leaves an admin', async () => {
    await expect(me(USER_A, `select admin_set_admin('${USER_A}', false)`)).rejects.toThrow(/another admin/)
    await expect(me(USER_A, `select admin_set_active('${USER_A}', false)`)).rejects.toThrow(/yourself/)
  })

  it('spends a code once, only with the right address', async () => {
    await me(USER_A, `select admin_invite('New@X.org ', '${LAB1}', '${HASH}')`)
    await expect(me(USER_A, `select admin_invite('b@x.org', null, '${HASH}')`)).rejects.toThrow(/already has an account/)
    const claim = (email: string, hash = HASH) => as(db, { role: 'service_role' }, () => q('select * from claim_invitation($1, $2)', [email, hash]))
    expect(await claim('other@x.org')).toHaveLength(0)
    expect((await claim('NEW@x.org'))[0]).toMatchObject({ email: 'new@x.org', lab_id: LAB1, kind: 'invite' })
    expect(await claim('new@x.org')).toHaveLength(0)
  })

  it('stops accepting a code after ten wrong ones, or seven days', async () => {
    const claim = (hash: string) => as(db, { role: 'service_role' }, () => q('select * from claim_invitation($1, $2)', ['new@x.org', hash]))
    await me(USER_A, `select admin_invite('new@x.org', null, '${HASH}')`)
    for (let i = 0; i < 10; i++) await claim('b'.repeat(64))
    expect(await claim(HASH)).toHaveLength(0)
    await me(USER_A, `select admin_invite('new@x.org', null, '${HASH}')`)
    await q(`update invitations set expires_at = now() - interval '1 minute'`)
    expect(await claim(HASH)).toHaveLength(0)
  })
})

describe('the migration', () => {
  it('can be run again, and makes the oldest account the first admin', async () => {
    const sql = readFileSync(join(__dirname, '../../supabase/migrations/20261223120000_labs.sql'), 'utf8')
    await plasmid(USER_A, 1)
    await share(USER_A, 'plasmids', [id(1)])
    await db.exec(`delete from admins; update auth.users set created_at = '2020-01-01' where id = '${USER_B}'`)
    await db.exec(sql)
    await db.exec(sql)
    expect(await q('select user_id from admins')).toEqual([{ user_id: USER_B }])
    expect((await q('select lab_id from plasmids'))[0].lab_id).toBe(LAB1)
  })
})
