import { beforeEach, describe, expect, it } from 'vitest'
import { as, freshDb, USER_A, USER_B, type Db } from './pg'

// Working together (V2.35.0): the owner (A), somebody on the experiment (B)
// and a stranger (C), against the real schema and its policies.

const USER_C = '00000000-0000-4000-8000-00000000000c'
const id = (n: number) => `40000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const [P, X, RUN, LONE] = [id(1), id(2), id(3), id(4)]
const T0 = '2026-12-23T10:00:00Z'

let db: Db
type R = Record<string, unknown>
const q = async (sql: string, params: unknown[] = []) => (await db.query<R>(sql, params)).rows
const me = (user: string, sql: string, params: unknown[] = []) => as(db, { user }, () => q(sql, params))
async function shared(user: string, sql: string, params: unknown[] = []) {
  await q(`select set_config('request.headers', '{"x-axolotl-scope":"shared"}', false)`)
  try {
    return await as(db, { user }, () => q(sql, params))
  } finally {
    await q(`select set_config('request.headers', '', false)`)
  }
}
const entry = (user: string, n: number, run = RUN, at = T0, body: R = { text: 'Loose pellet' }) =>
  shared(user, `insert into run_entries (id, run_id, kind, body, recorded_at) values ($1, $2, 'note', $3, $4) returning owner, body`, [id(n), run, JSON.stringify(body), at])
async function together(kind = 'experiment', item = X) {
  await me(USER_A, `select share_send($1, $2, $3, 'T', 'collaborate')`, [[USER_B], kind, item])
  const [{ s }] = (await me(USER_B, `select share_state() as s`)) as { s: { with_me: { id: string; state: string }[] } }[]
  await me(USER_B, `select share_answer($1, true)`, [s.with_me.find((w) => w.state === 'pending')!.id])
}
const sign = () => me(USER_A, `update experiments set signed_at = now(), signed_by = 'a@x.org', status = 'done' where id = $1`, [X])
const state = async (user: string) => (await me(user, `select together_state() as s`))[0].s as { asked_of_me: { id: string; title: string }[]; asked_by_me: { id: string; state: string }[] }

beforeEach(async () => {
  db = await freshDb()
  await db.exec(`insert into auth.users (id, email) values ('${USER_C}', 'c@x.org');
    update profiles set display_name = 'Mira' where id = '${USER_A}'; update profiles set display_name = 'Lena' where id = '${USER_B}'`)
  await me(USER_A, `insert into projects (id, code, name) values ($1, '0001', 'Knock-outs')`, [P])
  await me(USER_A, `insert into experiments (id, project_id, code, name) values ($1, $2, '0001-0000-0001', 'First')`, [X, P])
  await me(USER_A, `insert into runs (id, experiment_ref, protocol_snapshot, started_at) values ($1, $2, '{}', $4), ($3, null, '{}', $4)`, [RUN, X, LONE, T0])
})

describe('several people in one run', () => {
  it('takes an entry from somebody on the experiment, as the owner\'s and with their name', async () => {
    await expect(entry(USER_B, 10)).rejects.toThrow()
    await together()
    expect(await entry(USER_B, 10, RUN, T0, { text: 'Loose pellet', by: USER_C, by_name: 'Forged' })).toEqual([{ owner: USER_A, body: { text: 'Loose pellet', by: USER_B, by_name: 'Lena' } }])
    expect((await entry(USER_A, 11))[0]).toEqual({ owner: USER_A, body: { text: 'Loose pellet' } })
    expect(await me(USER_A, `select id from run_entries`)).toHaveLength(2)
    await expect(entry(USER_C, 12)).rejects.toThrow()
    await expect(entry(USER_B, 13, LONE)).rejects.toThrow()
  })

  it('leaves the run itself, and what is written, to nobody but the owner', async () => {
    await together('project', P)
    await entry(USER_B, 10)
    expect(await shared(USER_B, `update runs set status = 'finished' returning id`)).toHaveLength(0)
    await expect(shared(USER_B, `update run_entries set body = '{}'`)).rejects.toThrow(/permission denied/)
    await expect(shared(USER_B, `insert into runs (id, experiment_ref, protocol_snapshot, started_at) values ($1, $2, '{}', now())`, [id(30), X])).resolves.toBeDefined()
    expect((await q(`select owner from runs where id = $1`, [id(30)]))[0].owner).toBe(USER_B) // their own, not in A's record
    expect(await shared(USER_B, `delete from run_entries returning id`)).toHaveLength(0)
  })

  it('after the run is closed, takes only what was written before', async () => {
    await together()
    await me(USER_A, `update runs set status = 'finished', finished_at = '2026-12-23T11:00:00Z' where id = $1`, [RUN])
    await entry(USER_B, 10, RUN, '2026-12-23T10:59:00Z')
    await expect(entry(USER_B, 11, RUN, '2026-12-23T11:01:00Z')).rejects.toThrow(/closed/)
    await sign()
    await expect(entry(USER_B, 12, RUN, '2026-12-23T10:59:00Z')).rejects.toThrow(/signed/)
  })

  it('stops when the share does', async () => {
    await together()
    await q(`update shares set state = 'stopped'`)
    await expect(entry(USER_B, 10)).rejects.toThrow()
  })
})

describe('a witness', () => {
  const ask = (to = USER_B) => me(USER_A, `select witness_ask($1, $2, '1-0-1 First')`, [X, to])

  it('reads the whole record and signs it, and the experiment says so', async () => {
    await expect(ask()).rejects.toThrow(/sign the experiment first/)
    await entry(USER_A, 10)
    await sign()
    await expect(ask(USER_A)).rejects.toThrow(/cannot be a witness/)
    await expect(me(USER_C, `select witness_ask($1, $2, 'x')`, [X, USER_B])).rejects.toThrow()
    await ask()
    await ask() // twice is once
    const [asked] = (await state(USER_B)).asked_of_me
    expect(asked.title).toBe('1-0-1 First')
    expect((await state(USER_B)).asked_of_me).toHaveLength(1)
    const read = async (u: string) => (await me(u, `select witness_record($1) as r`, [asked.id]))[0].r as { runs: R[]; entries: R[]; experiment: R; project: R } | null
    expect(await read(USER_B)).toMatchObject({ experiment: { name: 'First' }, project: { name: 'Knock-outs' }, runs: [{ id: RUN }], entries: [{ id: id(10) }] })
    expect(await read(USER_C)).toBeNull()
    await expect(me(USER_C, `select witness_answer($1, true)`, [asked.id])).rejects.toThrow(/no longer waiting/)

    await me(USER_B, `select witness_answer($1, true)`, [asked.id])
    const [x] = await me(USER_A, `select witnesses, changed_by, signed_by from experiments where id = $1`, [X])
    expect(x).toMatchObject({ witnesses: [{ id: asked.id, name: 'Lena' }], changed_by: USER_A, signed_by: 'a@x.org' })
    expect(await read(USER_B)).toBeNull()
    await me(USER_A, `select witness_withdraw($1)`, [asked.id])
    expect((await q(`select state from witnesses`))[0].state).toBe('signed')
  })

  it('cannot be made up, and survives a trip out of the cloud and corrections', async () => {
    await me(USER_A, `update experiments set witnesses = '[{"name":"Nobody"}]' where id = $1`, [X])
    expect((await q(`select witnesses from experiments`))[0].witnesses).toEqual([])
    await sign()
    await ask()
    await me(USER_B, `select witness_answer($1, true)`, [(await state(USER_B)).asked_of_me[0].id])
    await me(USER_A, `update experiments set corrections = '[{"id":"1","at":"x","author":"a","reason":"r","text":"t"}]' where id = $1`, [X])
    await me(USER_A, `delete from experiments where id = $1`, [X]).catch(() => q(`delete from experiments`))
    await me(USER_A, `insert into experiments (id, project_id, code, name, signed_at, signed_by) values ($1, $2, '1', 'First', now(), 'a')`, [X, P])
    expect((await q(`select witnesses from experiments`))[0].witnesses).toMatchObject([{ name: 'Lena' }])
  })

  it('may say no, and the owner clears it away or takes the question back', async () => {
    await sign()
    await ask()
    await me(USER_B, `select witness_answer($1, false)`, [(await state(USER_B)).asked_of_me[0].id])
    const [no] = (await state(USER_A)).asked_by_me
    expect(no.state).toBe('declined')
    await me(USER_C, `select witness_withdraw($1)`, [no.id])
    expect((await state(USER_A)).asked_by_me).toHaveLength(1)
    await me(USER_A, `select witness_withdraw($1)`, [no.id])
    expect((await state(USER_A)).asked_by_me).toEqual([])
    expect((await q(`select witnesses from experiments`))[0].witnesses).toEqual([])
  })
})

describe('handing over', () => {
  const [LAB, RE, LOT, LINE, LOG, NOTE, OWN, PL] = [50, 51, 52, 53, 54, 55, 56, 57].map(id)
  const over = (all: boolean, by = USER_C, to = USER_B) => me(by, `select admin_hand_over($1, $2, $3) as n`, [USER_A, to, all])
  const ownerOf = async (table: string, x: string) => (await q(`select owner from ${table} where id = $1`, [x]))[0].owner

  beforeEach(async () => {
    await q(`insert into admins (user_id) values ($1)`, [USER_C])
    await q(`insert into labs (id, name) values ($1, 'Lab')`, [LAB])
    await me(USER_A, `insert into reagents (id, name) values ($1, 'Agarose')`, [RE])
    await me(USER_A, `insert into reagent_lots (id, reagent_id, lot_no) values ($1, $2, 'L1')`, [LOT, RE])
    await me(USER_A, `insert into culture_lines (id, name) values ($1, '3D7')`, [LINE])
    await me(USER_A, `insert into culture_log (id, line_id, kind, at) values ($1, $2, 'note', now())`, [LOG, LINE])
    await me(USER_A, `insert into notes (id, title, project_id) values ($1, 'Filed', $3), ($2, 'Private', null)`, [NOTE, OWN, P])
    await me(USER_A, `insert into plasmids (id, name) values ($1, 'pPrivate')`, [PL])
    await q(`select set_config('axolotl.sharing', 'yes', false)`)
    await q(`update reagents set lab_id = $1`, [LAB])
    await q(`update reagent_lots set lab_id = $1`, [LAB])
    await q(`select set_config('axolotl.sharing', '', false)`)
  })
  const close = () => me(USER_C, `select admin_set_active($1, false)`, [USER_A])

  it('is for an admin, and only from a closed account to an open one', async () => {
    await expect(over(true)).rejects.toThrow(/deactivate this account first/)
    await close()
    await expect(over(true, USER_B)).rejects.toThrow(/only an admin/)
    await expect(me(USER_B, `select admin_handover_preview($1)`, [USER_A])).rejects.toThrow(/only an admin/)
    await expect(over(true, USER_C, USER_A)).rejects.toThrow()
  })

  it('moves the lab library alone', async () => {
    await close()
    await over(false)
    for (const [t, x] of [['reagents', RE], ['reagent_lots', LOT]] as const) expect(await ownerOf(t, x)).toBe(USER_B)
    for (const [t, x] of [['projects', P], ['plasmids', PL], ['culture_lines', LINE], ['notes', NOTE]] as const) expect(await ownerOf(t, x)).toBe(USER_A)
    expect((await q(`select lab_id from reagents`))[0].lab_id).toBe(LAB)
  })

  it('or everything but what is personal, with its numbers, names and signatures', async () => {
    await together()
    await entry(USER_B, 10)
    await sign()
    await me(USER_A, `select witness_ask($1, $2, 'First')`, [X, USER_B])
    await me(USER_B, `select witness_answer($1, true)`, [(await state(USER_B)).asked_of_me[0].id])
    await me(USER_A, `select share_send($1, 'project', $2, 'T', 'collaborate')`, [[USER_C], P])
    const before = (await q(`select updated_at from run_entries`))[0].updated_at as Date
    await close()
    const [{ r }] = (await me(USER_C, `select admin_handover_preview($1) as r`, [USER_A])) as { r: { kinds: Record<string, { library: number; all: number }>; offloaded: number } }[]
    expect(r).toMatchObject({ kinds: { projects: { library: 0, all: 1 }, reagents: { library: 1, all: 1 } }, offloaded: 0 })
    await over(true)
    for (const [t, x] of [['projects', P], ['experiments', X], ['runs', RUN], ['run_entries', id(10)], ['reagents', RE], ['reagent_lots', LOT], ['culture_lines', LINE], ['culture_log', LOG], ['plasmids', PL], ['notes', NOTE]] as const)
      expect(await ownerOf(t, x), t).toBe(USER_B)
    expect(await ownerOf('notes', OWN)).toBe(USER_A)
    expect((await q(`select code, handed_from from projects`))[0]).toEqual({ code: '0001', handed_from: 'Mira' })
    expect((await q(`select signed_by, witnesses from experiments`))[0]).toMatchObject({ signed_by: 'a@x.org', witnesses: [{ name: 'Lena' }] })
    expect((await q(`select body, updated_at from run_entries`))[0]).toMatchObject({ body: { by_name: 'Lena' } })
    expect(((await q(`select updated_at from run_entries`))[0].updated_at as Date).getTime()).toBeGreaterThan(before.getTime())
    // B has it now; C's share goes on with B.
    expect(await q(`select from_user, to_user, state from shares order by state`)).toEqual([{ from_user: USER_B, to_user: USER_C, state: 'pending' }, { from_user: USER_A, to_user: USER_B, state: 'stopped' }])
    // An ordinary save cannot give anything away.
    await me(USER_B, `update projects set owner = $1`, [USER_C]).catch(() => undefined)
    expect(await ownerOf('projects', P)).toBe(USER_B)
  })
})
