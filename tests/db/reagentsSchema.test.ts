import { as, freshDb, USER_A, USER_B, type Db } from './pg'

// Reagents and lots in Postgres: each user sees only their own, a lot can
// only belong to the same user's reagent, and a run entry can carry the lot
// it used while staying append-only.

const A2 = { user: USER_A, aal: 'aal2' as const }
const B2 = { user: USER_B, aal: 'aal2' as const }
const A1 = { user: USER_A, aal: 'aal1' as const }
const uuid = () => crypto.randomUUID()

let db: Db
beforeAll(async () => {
  db = await freshDb()
})
beforeEach(async () => {
  await db.exec('truncate reagent_lots, reagents, run_entries, runs cascade')
})

const q = (sql: string, params: unknown[] = []) => db.query<Record<string, unknown>>(sql, params)
const addReagent = (who: { user: string; aal: 'aal1' | 'aal2' } = A2, name = 'NaCl') => {
  const id = uuid()
  return as(db, who, () => q(`insert into reagents (id, name, mw) values ($1, $2, 58.44)`, [id, name])).then(() => id)
}
const addLot = (reagent: string, who = A2, lot = 'L1') => {
  const id = uuid()
  return as(db, who, () => q(`insert into reagent_lots (id, reagent_id, lot_no, expires_on) values ($1, $2, $3, '2027-01-01')`, [id, reagent, lot])).then(() => id)
}

describe('reagents and lots', () => {
  it('each user sees only their own', async () => {
    const r = await addReagent(A2, 'A salt')
    await addLot(r)
    await addReagent(B2, 'B salt')
    expect((await as(db, A2, () => q('select name from reagents'))).rows).toEqual([{ name: 'A salt' }])
    expect((await as(db, B2, () => q('select count(*)::int as n from reagent_lots'))).rows[0]).toEqual({ n: 0 })
  })

  it('a lot cannot be hung on someone else’s reagent', async () => {
    const theirs = await addReagent(B2)
    await expect(addLot(theirs, A2)).rejects.toThrow()
  })

  it('needs a second factor and refuses bad values', async () => {
    await expect(addReagent(A1)).rejects.toThrow()
    await expect(as(db, A2, () => q(`insert into reagents (id, name, mw) values ($1, 'x', -1)`, [uuid()]))).rejects.toThrow(/mw_check/)
    await expect(as(db, A2, () => q(`insert into reagents (id, name, category) values ($1, 'x', 'potion')`, [uuid()]))).rejects.toThrow(/category_check/)
    const r = await addReagent()
    await expect(as(db, A2, () => q(`insert into reagent_lots (id, reagent_id, lot_no, status) values ($1, $2, 'L', 'lost')`, [uuid(), r]))).rejects.toThrow(/status_check/)
    // V2.29.0: the owner may delete a retired reagent for good from the
    // Archive, and only their own.
    const mine = await addReagent()
    await as(db, B2, () => q('delete from reagents where id = $1', [mine]))
    await as(db, A2, () => q('delete from reagent_lots where reagent_id = $1', [mine]))
    await as(db, A2, () => q('delete from reagents where id = $1', [mine]))
    expect((await as(db, A2, () => q('select count(*) from reagents where id = $1', [mine]))).rows[0]).toEqual({ count: 0 })
  })

  it('can be updated by the owner, e.g. a lot marked open', async () => {
    const lot = await addLot(await addReagent())
    await as(db, A2, () => q(`update reagent_lots set status = 'in_use', opened_on = '2026-12-02' where id = $1`, [lot]))
    expect((await as(db, A2, () => q('select status from reagent_lots'))).rows).toEqual([{ status: 'in_use' }])
  })
})

describe('a run entry records the lot', () => {
  it('in lot_id, and stays append-only', async () => {
    const lot = await addLot(await addReagent())
    const run = uuid()
    const entry = uuid()
    await as(db, A2, async () => {
      await q(`insert into runs (id, protocol_snapshot, started_at) values ($1, '{}', now())`, [run])
      await q(`insert into run_entries (id, run_id, kind, step_id, body, recorded_at, lot_id) values ($1, $2, 'value', 'm1', '{"kind":"lot","lot_no":"L1"}', now(), $3)`, [entry, run, lot])
    })
    expect((await as(db, A2, () => q('select lot_id from run_entries where lot_id = $1', [lot]))).rows).toEqual([{ lot_id: lot }])
    await expect(as(db, A2, () => q('update run_entries set lot_id = null'))).rejects.toThrow()
  })
})
