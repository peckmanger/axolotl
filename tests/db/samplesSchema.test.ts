import { as, freshDb, USER_A, USER_B, type Db } from './pg'

// Personal storage in Postgres: each user sees only their own freezers,
// boxes and samples; a box belongs to a unit of the same user; a sample
// number is handed out once; and two tubes cannot share a position.

const A2 = { user: USER_A, aal: 'aal2' as const }
const B2 = { user: USER_B, aal: 'aal2' as const }
const A1 = { user: USER_A, aal: 'aal1' as const }
const uuid = () => crypto.randomUUID()

let db: Db
beforeAll(async () => {
  db = await freshDb()
})
beforeEach(async () => {
  await db.exec('truncate samples, sample_boxes, storage_units cascade')
})

const q = (sql: string, params: unknown[] = []) => db.query<Record<string, unknown>>(sql, params)
const addUnit = async (who: { user: string; aal: 'aal1' | 'aal2' } = A2, name = 'F3') => {
  const id = uuid()
  await as(db, who, () => q(`insert into storage_units (id, name, kind) values ($1, $2, 'freezer_minus80')`, [id, name]))
  return id
}
const addBox = async (unit: string, who = A2, name = 'Box 1') => {
  const id = uuid()
  await as(db, who, () => q(`insert into sample_boxes (id, unit_id, name) values ($1, $2, $3)`, [id, unit, name]))
  return id
}
const addSample = async (box: string | null, number: number, position: string | null, who = A2, name = 'gDNA') => {
  const id = uuid()
  await as(db, who, () => q(`insert into samples (id, number, name, kind, box_id, position) values ($1, $2, $3, 'dna', $4, $5)`, [id, number, name, box, position]))
  return id
}

describe('freezers, boxes and samples', () => {
  it('each user sees only their own', async () => {
    const unit = await addUnit(A2, 'A freezer')
    await addSample(await addBox(unit), 1, 'A1')
    await addUnit(B2, 'B freezer')
    expect((await as(db, A2, () => q('select name from storage_units'))).rows).toEqual([{ name: 'A freezer' }])
    expect((await as(db, B2, () => q('select count(*)::int as n from samples'))).rows[0]).toEqual({ n: 0 })
  })

  it('a box cannot be put in someone else’s freezer, nor a sample in their box', async () => {
    const theirUnit = await addUnit(B2)
    await expect(addBox(theirUnit, A2)).rejects.toThrow()
    const theirBox = await addBox(theirUnit, B2)
    await expect(addSample(theirBox, 1, 'A1', A2)).rejects.toThrow()
  })

  it('hands a number out once, and keeps it after the sample is retired', async () => {
    const box = await addBox(await addUnit())
    const first = await addSample(box, 248, 'A1')
    await expect(addSample(box, 248, 'A2')).rejects.toThrow()
    await as(db, A2, () => q(`update samples set deleted_at = now() where id = $1`, [first]))
    await expect(addSample(box, 248, 'A2')).rejects.toThrow()
  })

  it('keeps one tube to a position, and frees it again when the tube goes', async () => {
    const box = await addBox(await addUnit())
    const first = await addSample(box, 1, 'B4')
    await expect(addSample(box, 2, 'B4')).rejects.toThrow()
    await as(db, A2, () => q(`update samples set deleted_at = now() where id = $1`, [first]))
    await expect(addSample(box, 3, 'B4')).resolves.toBeTruthy()
  })

  it('a sample may have no place yet, and several may wait together', async () => {
    await addSample(null, 1, null)
    await expect(addSample(null, 2, null)).resolves.toBeTruthy()
    expect((await as(db, A2, () => q('select count(*)::int as n from samples where box_id is null'))).rows[0]).toEqual({ n: 2 })
  })

  it('needs a second factor and refuses bad values', async () => {
    await expect(addUnit(A1)).rejects.toThrow()
    await expect(as(db, A2, () => q(`insert into storage_units (id, name, kind) values ($1, 'x', 'cupboard')`, [uuid()]))).rejects.toThrow(/kind_check/)
    const unit = await addUnit()
    await expect(as(db, A2, () => q(`insert into sample_boxes (id, unit_id, name, rows) values ($1, $2, 'b', 99)`, [uuid(), unit]))).rejects.toThrow(/rows_check/)
    const box = await addBox(unit)
    await expect(addSample(box, 1, 'zz9')).rejects.toThrow(/position_check/)
    await expect(as(db, A2, () => q(`insert into samples (id, number, name, kind) values ($1, 1, 'x', 'rock')`, [uuid()]))).rejects.toThrow(/kind_check/)
    const s5 = await addSample(box, 5, 'A1')
    // V2.29.0: the Archive deletes a retired tube for good — the owner's own.
    await as(db, B2, () => q('delete from samples where id = $1', [s5]))
    expect((await as(db, A2, () => q('select count(*) from samples where id = $1', [s5]))).rows[0]).toEqual({ count: 1 })
    await as(db, A2, () => q('delete from samples where id = $1', [s5]))
    expect((await as(db, A2, () => q('select count(*) from samples where id = $1', [s5]))).rows[0]).toEqual({ count: 0 })
  })

  it('can be updated by the owner, e.g. a tube moved to another position', async () => {
    const box = await addBox(await addUnit())
    const s = await addSample(box, 1, 'A1')
    await as(db, A2, () => q(`update samples set position = 'C7' where id = $1`, [s]))
    expect((await as(db, A2, () => q('select position from samples'))).rows).toEqual([{ position: 'C7' }])
  })
})
