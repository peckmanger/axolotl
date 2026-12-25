import { as, freshDb, USER_A, USER_B, type Db } from './pg'

// The Mouse House in Postgres (V2.37.0): each person sees only their own
// cages and mice, a mouse sits in a cage of the same owner, and the history
// can only be added to — it is the record an animal facility may be asked
// about, so nothing in it can be rewritten or removed.

const A2 = { user: USER_A, aal: 'aal2' as const }
const B2 = { user: USER_B, aal: 'aal2' as const }
const A1 = { user: USER_A, aal: 'aal1' as const }
const uuid = () => crypto.randomUUID()

let db: Db
beforeAll(async () => {
  db = await freshDb()
})
beforeEach(async () => {
  await db.exec('truncate mouse_events, mice, mouse_cages cascade')
})

const q = (sql: string, params: unknown[] = []) => db.query<Record<string, unknown>>(sql, params)

const addCage = async (number = 14, who = A2) => {
  const id = uuid()
  await as(db, who, () => q(`insert into mouse_cages (id, number) values ($1, $2)`, [id, number]))
  return id
}
const addMouse = async (cage: string | null, number = 248, who = A2) => {
  const id = uuid()
  await as(db, who, () => q(`insert into mice (id, number, cage_id, marking) values ($1, $2, $3, 1)`, [id, number, cage]))
  return id
}
const addEvent = async (mouse: string, text = 'Added to C-014', who = A2) => {
  const id = uuid()
  await as(db, who, () => q(`insert into mouse_events (id, mouse_id, kind, text) values ($1, $2, 'added', $3)`, [id, mouse, text]))
  return id
}

describe('cages and mice', () => {
  it('each person sees only their own', async () => {
    await addMouse(await addCage())
    expect((await as(db, A2, () => q('select number from mice'))).rows).toHaveLength(1)
    expect((await as(db, B2, () => q('select number from mice'))).rows).toEqual([])
    expect((await as(db, B2, () => q('select number from mouse_cages'))).rows).toEqual([])
  })

  it('needs two factors, even to read', async () => {
    await addCage()
    expect((await as(db, A1, () => q('select * from mouse_cages'))).rows).toEqual([])
    await expect(as(db, A1, () => q(`insert into mouse_cages (id, number) values ($1, 2)`, [uuid()]))).rejects.toThrow(/row-level security/)
  })

  it('refuses a row written under somebody else', async () => {
    await expect(as(db, A2, () => q(`insert into mice (id, number, owner) values ($1, 1, $2)`, [uuid(), USER_B]))).rejects.toThrow()
  })

  it('will not put a mouse in a cage that is not yours', async () => {
    const theirs = await addCage(1, B2)
    await expect(as(db, A2, () => q(`insert into mice (id, number, cage_id) values ($1, 1, $2)`, [uuid(), theirs]))).rejects.toThrow(/foreign key|violates/)
  })

  it('keeps a mouse when its cage goes, so the history still reads', async () => {
    const cage = await addCage()
    const mouse = await addMouse(cage)
    await as(db, A2, () => q('delete from mouse_cages where id = $1', [cage])).catch(() => undefined)
    // A cage is closed, not deleted; but if one ever goes, the mouse stays.
    const rows = await as(db, A2, () => q('select cage_id from mice where id = $1', [mouse]))
    expect(rows.rows).toHaveLength(1)
  })

  it('checks the marking scheme and the fur against the list', async () => {
    await expect(as(db, A2, () => q(`insert into mice (id, number, fur) values ($1, 1, 'tartan')`, [uuid()]))).rejects.toThrow(/check constraint|violates/)
    await expect(as(db, A2, () => q(`insert into mice (id, number, marking_scheme) values ($1, 1, 'guesswork')`, [uuid()]))).rejects.toThrow(/check constraint|violates/)
    // 'ear' is kept open for the day the facility's chart is to hand.
    const ok = await as(db, A2, () => q(`insert into mice (id, number, marking_scheme) values ($1, 1, 'ear')`, [uuid()]))
    expect(ok.affectedRows).toBe(1)
  })

  it('will not make a mouse its own parent', async () => {
    const id = uuid()
    await expect(as(db, A2, () => q(`insert into mice (id, number, mother_id) values ($1, 1, $1)`, [id]))).rejects.toThrow(/check constraint|violates/)
  })

  it('takes a mouse off the list with deleted_at, and keeps its number', async () => {
    const mouse = await addMouse(await addCage())
    await as(db, A2, () => q('update mice set deleted_at = now() where id = $1', [mouse]))
    const rows = await as(db, A2, () => q('select number, deleted_at from mice where id = $1', [mouse]))
    expect(rows.rows[0].number).toBe(248)
    expect(rows.rows[0].deleted_at).not.toBeNull()
  })

  it('moves updated_at on every change, and never the owner', async () => {
    const mouse = await addMouse(null)
    const before = await as(db, A2, () => q('select updated_at from mice where id = $1', [mouse]))
    await new Promise((r) => setTimeout(r, 5))
    await as(db, A2, () => q(`update mice set owner = $2 where id = $1`, [mouse, USER_B])).catch(() => undefined)
    await as(db, A2, () => q(`update mice set strain = 'C57BL/6J' where id = $1`, [mouse]))
    const after = await as(db, A2, () => q('select owner, updated_at from mice where id = $1', [mouse]))
    expect(after.rows[0].owner).toBe(USER_A)
    expect(new Date(String(after.rows[0].updated_at)).getTime()).toBeGreaterThanOrEqual(new Date(String(before.rows[0].updated_at)).getTime())
  })
})

describe('the history', () => {
  it('can be added to and read, by its owner alone', async () => {
    const mouse = await addMouse(await addCage())
    await addEvent(mouse)
    expect((await as(db, A2, () => q('select text from mouse_events'))).rows).toHaveLength(1)
    expect((await as(db, B2, () => q('select text from mouse_events'))).rows).toEqual([])
  })

  it('cannot be rewritten or removed, not even by its owner', async () => {
    const mouse = await addMouse(await addCage())
    const event = await addEvent(mouse)
    const changed = await as(db, A2, () => q(`update mouse_events set text = 'Something else' where id = $1`, [event])).catch(() => ({ affectedRows: 0 }))
    expect(changed.affectedRows).toBe(0)
    const removed = await as(db, A2, () => q('delete from mouse_events where id = $1', [event])).catch(() => ({ affectedRows: 0 }))
    expect(removed.affectedRows).toBe(0)
    expect((await as(db, A2, () => q('select text from mouse_events where id = $1', [event]))).rows[0].text).toBe('Added to C-014')
  })

  it('belongs to a mouse of the same person', async () => {
    const theirs = await addMouse(null, 1, B2)
    await expect(as(db, A2, () => q(`insert into mouse_events (id, mouse_id, kind, text) values ($1, $2, 'note', 'x')`, [uuid(), theirs]))).rejects.toThrow(/foreign key|violates/)
  })

  it('holds a mouse in place: one with a history cannot be deleted', async () => {
    const mouse = await addMouse(await addCage())
    await addEvent(mouse)
    await expect(as(db, A2, () => q('delete from mice where id = $1', [mouse]))).rejects.toThrow()
  })

  it('wants a line that says something', async () => {
    const mouse = await addMouse(null)
    await expect(as(db, A2, () => q(`insert into mouse_events (id, mouse_id, kind, text) values ($1, $2, 'note', '')`, [uuid(), mouse]))).rejects.toThrow(/check constraint|violates/)
  })
})

describe('how much of the cloud this takes', () => {
  it('counts the new tables too', async () => {
    await addMouse(await addCage())
    const rows = await as(db, A2, () => q('select kind, rows from storage_usage()'))
    const kinds = rows.rows.map((r) => r.kind)
    expect(kinds).toEqual(expect.arrayContaining(['mouse_cages', 'mice', 'mouse_events']))
    expect(Number(rows.rows.find((r) => r.kind === 'mice')?.rows)).toBe(1)
  })
})
