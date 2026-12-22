import { as, freshDb, USER_A, USER_B, type Db } from './pg'

// Instruments in Postgres (V2.20.0): each user sees only their own machines,
// a second factor is required like everywhere else, and a retired machine
// stays in the table so an old protocol still says which one it was.

const A2 = { user: USER_A, aal: 'aal2' as const }
const B2 = { user: USER_B, aal: 'aal2' as const }
const A1 = { user: USER_A, aal: 'aal1' as const }
const uuid = () => crypto.randomUUID()

let db: Db
beforeAll(async () => {
  db = await freshDb()
})
beforeEach(async () => {
  await db.exec('truncate instruments cascade')
})

const q = (sql: string, params: unknown[] = []) => db.query<Record<string, unknown>>(sql, params)
const add = async (who: { user: string; aal: 'aal1' | 'aal2' } = A2, name = 'Axio Observer', type = 'microscope') => {
  const id = uuid()
  await as(db, who, () => q(`insert into instruments (id, name, type) values ($1, $2, $3)`, [id, name, type]))
  return id
}

describe('instruments', () => {
  it('each user sees only their own', async () => {
    await add(A2, 'Mine')
    await add(B2, 'Theirs')
    const mine = await as(db, A2, () => q('select name from instruments'))
    expect(mine.rows.map((r) => r.name)).toEqual(['Mine'])
  })

  it('cannot be read or written without the second factor', async () => {
    await add(A2)
    const read = await as(db, A1, () => q('select * from instruments'))
    expect(read.rows).toHaveLength(0)
    await expect(add(A1)).rejects.toThrow()
  })

  it('refuses to be inserted under someone else’s name', async () => {
    await expect(as(db, A2, () => q(`insert into instruments (id, name, owner) values ($1, 'Sneaky', $2)`, [uuid(), USER_B]))).rejects.toThrow()
  })

  it('only accepts a type it knows', async () => {
    await expect(add(A2, 'Mystery', 'teleporter')).rejects.toThrow()
  })

  it('needs a name', async () => {
    await expect(as(db, A2, () => q(`insert into instruments (id, name) values ($1, '')`, [uuid()])).catch((e: unknown) => Promise.reject(e))).rejects.toThrow()
  })

  it('keeps a retired machine, so a protocol that used it still reads', async () => {
    const id = await add(A2, 'Old spinner', 'centrifuge')
    await as(db, A2, () => q('update instruments set deleted_at = now() where id = $1', [id]))
    const rows = await as(db, A2, () => q('select deleted_at from instruments where id = $1', [id]))
    expect(rows.rows[0].deleted_at).not.toBeNull()
  })

  it('stamps created_at and updated_at itself', async () => {
    const id = await add(A2)
    const first = await as(db, A2, () => q('select created_at, updated_at from instruments where id = $1', [id]))
    expect(first.rows[0].created_at).toBeTruthy()
    await as(db, A2, () => q(`update instruments set location = 'Room 4.12' where id = $1`, [id]))
    const second = await as(db, A2, () => q('select updated_at from instruments where id = $1', [id]))
    expect(new Date(String(second.rows[0].updated_at)).getTime()).toBeGreaterThanOrEqual(new Date(String(first.rows[0].updated_at)).getTime())
  })

  it('holds the service dates and the out-of-action flag', async () => {
    const id = await add(A2, 'Thermocycler 1', 'thermocycler')
    await as(db, A2, () =>
      q(`update instruments set serviced_on = '2026-06-01', service_due = '2027-06-01', out_of_action = true where id = $1`, [id]),
    )
    const rows = await as(db, A2, () => q('select service_due, out_of_action from instruments where id = $1', [id]))
    expect(rows.rows[0].out_of_action).toBe(true)
  })
})
