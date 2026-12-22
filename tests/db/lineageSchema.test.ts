import { as, freshDb, USER_A, USER_B, type Db } from './pg'
const A2 = { user: USER_A, aal: 'aal2' as const }
const B2 = { user: USER_B, aal: 'aal2' as const }
const uuid = () => crypto.randomUUID()
let db: Db
beforeAll(async () => { db = await freshDb() })
const q = (sql: string, params: unknown[] = []) => db.query<Record<string, unknown>>(sql, params)

it('the new columns, the events table and the outputs entry all exist', async () => {
  const unit = uuid(), box = uuid(), parent = uuid(), child = uuid()
  await as(db, A2, async () => {
    await q(`insert into storage_units (id, name) values ($1, 'F3')`, [unit])
    await q(`insert into sample_boxes (id, unit_id, name) values ($1, $2, 'Box 1')`, [box, unit])
    await q(`insert into samples (id, number, name, kind, box_id, position, conc_ng_ul, a260_280, measured_on, made_as, from_step, access_note)
             values ($1, 1, 'mini', 'plasmid', $2, 'A1', 98.5, 1.78, '2026-12-03', 'Tube 1', '3', 'Ask Paul')`, [parent, box])
    await q(`insert into samples (id, number, name, kind, parent_id, thaw_count) values ($1, 2, 'insert', 'dna', $2, 2)`, [child, parent])
    await q(`insert into sample_events (id, sample_id, kind, text) values ($1, $2, 'made', 'Digested out of S-0001')`, [uuid(), child])
  })
  const rows = await as(db, A2, () => q(`select thaw_count, parent_id from samples where id = $1`, [child]))
  expect(Number(rows.rows[0].thaw_count)).toBe(2)
  expect(rows.rows[0].parent_id).toBe(parent)
})

it('a sample cannot be its own parent, and another user sees no events', async () => {
  const id = uuid()
  await as(db, A2, () => q(`insert into samples (id, number, name, kind) values ($1, 90, 'x', 'dna')`, [id]))
  await expect(as(db, A2, () => q(`update samples set parent_id = id where id = $1`, [id]))).rejects.toThrow()
  const mine = await as(db, B2, () => q(`select * from sample_events`))
  expect(mine.rows).toHaveLength(0)
})
