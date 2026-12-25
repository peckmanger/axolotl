import { as, freshDb, USER_A, USER_B, type Db } from './pg'

// A mouse on a study, in Postgres (V2.M2.0): what was measured and what became
// of the animal. Both lists are the record a facility may be asked for, so
// neither can be rewritten or removed — a correction is a new line that names
// the line it corrects.

const A2 = { user: USER_A, aal: 'aal2' as const }
const B2 = { user: USER_B, aal: 'aal2' as const }
const A1 = { user: USER_A, aal: 'aal1' as const }
const uuid = () => crypto.randomUUID()

let db: Db
beforeAll(async () => {
  db = await freshDb()
})
beforeEach(async () => {
  await db.exec('truncate mouse_discards, mouse_readings, mouse_events, mice, mouse_cages cascade')
})

const q = (sql: string, params: unknown[] = []) => db.query<Record<string, unknown>>(sql, params)

const addMouse = async (who = A2, number = 248) => {
  const id = uuid()
  await as(db, who, () => q(`insert into mice (id, number) values ($1, $2)`, [id, number]))
  return id
}
const addCount = async (mouse: string, value = 2.5, who = A2) => {
  const id = uuid()
  await as(db, who, () => q(`insert into mouse_readings (id, mouse_id, kind, parasitaemia) values ($1, $2, 'parasitaemia', $3)`, [id, mouse, value]))
  return id
}
const addDiscard = async (mouse: string, who = A2, corrects: string | null = null) => {
  const id = uuid()
  await as(db, who, () =>
    q(`insert into mouse_discards (id, mouse_id, happened_on, reason, method, corrects) values ($1, $2, current_date, 'Endpoint', 'Schedule 1', $3)`, [
      id,
      mouse,
      corrects,
    ]),
  )
  return id
}

describe('what a mouse is in a study for', () => {
  it('holds the group, the day it was infected and what it was given', async () => {
    const mouse = await addMouse()
    await as(db, A2, () =>
      q(
        `update mice set study_group = 'Treated', infected_on = date '2026-12-20', infecting_parasite = 'P. berghei ANKA', cell_line = 'ANKA-GFP', transfected = true where id = $1`,
        [mouse],
      ),
    )
    const row = (await as(db, A2, () => q('select study_group, infected_on, transfected from mice where id = $1', [mouse]))).rows[0]
    expect(row.study_group).toBe('Treated')
    expect(row.transfected).toBe(true)
  })

  it('starts with no transfection, so an old row reads as one that was not', async () => {
    const mouse = await addMouse()
    expect((await as(db, A2, () => q('select transfected, endpoint_percent from mice where id = $1', [mouse]))).rows[0]).toEqual({ transfected: false, endpoint_percent: null })
  })

  it('keeps its own endpoint and bleed interval inside sensible bounds', async () => {
    const mouse = await addMouse()
    await expect(as(db, A2, () => q('update mice set endpoint_percent = 120 where id = $1', [mouse]))).rejects.toThrow(/check constraint|violates/)
    await expect(as(db, A2, () => q('update mice set bleed_every_days = 0 where id = $1', [mouse]))).rejects.toThrow(/check constraint|violates/)
    const ok = await as(db, A2, () => q('update mice set endpoint_percent = 20, bleed_every_days = 2 where id = $1', [mouse]))
    expect(ok.affectedRows).toBe(1)
  })
})

describe('the readings', () => {
  it('are read by their owner alone', async () => {
    await addCount(await addMouse())
    expect((await as(db, A2, () => q('select parasitaemia from mouse_readings'))).rows).toHaveLength(1)
    expect((await as(db, B2, () => q('select parasitaemia from mouse_readings'))).rows).toEqual([])
  })

  it('need two factors', async () => {
    const mouse = await addMouse()
    expect((await as(db, A1, () => q('select * from mouse_readings'))).rows).toEqual([])
    await expect(as(db, A1, () => q(`insert into mouse_readings (id, mouse_id, kind) values ($1, $2, 'bleed')`, [uuid(), mouse]))).rejects.toThrow(/row-level security/)
  })

  it('cannot be changed or removed, not even by their owner', async () => {
    const mouse = await addMouse()
    const count = await addCount(mouse, 2.5)
    const changed = await as(db, A2, () => q('update mouse_readings set parasitaemia = 9 where id = $1', [count])).catch(() => ({ affectedRows: 0 }))
    expect(changed.affectedRows).toBe(0)
    const removed = await as(db, A2, () => q('delete from mouse_readings where id = $1', [count])).catch(() => ({ affectedRows: 0 }))
    expect(removed.affectedRows).toBe(0)
    expect(Number((await as(db, A2, () => q('select parasitaemia from mouse_readings where id = $1', [count]))).rows[0].parasitaemia)).toBe(2.5)
  })

  it('refuse a count that is not a percentage, and a kind nobody knows', async () => {
    const mouse = await addMouse()
    await expect(as(db, A2, () => q(`insert into mouse_readings (id, mouse_id, kind, parasitaemia) values ($1, $2, 'parasitaemia', 120)`, [uuid(), mouse]))).rejects.toThrow(
      /check constraint|violates/,
    )
    await expect(as(db, A2, () => q(`insert into mouse_readings (id, mouse_id, kind) values ($1, $2, 'vibes')`, [uuid(), mouse]))).rejects.toThrow(/check constraint|violates/)
  })

  it('belong to a mouse of the same person', async () => {
    const theirs = await addMouse(B2, 1)
    await expect(as(db, A2, () => q(`insert into mouse_readings (id, mouse_id, kind) values ($1, $2, 'bleed')`, [uuid(), theirs]))).rejects.toThrow(/foreign key|violates/)
  })

  it('hold a mouse in place: one that has been counted cannot be deleted', async () => {
    const mouse = await addMouse()
    await addCount(mouse)
    await expect(as(db, A2, () => q('delete from mice where id = $1', [mouse]))).rejects.toThrow()
  })
})

describe('the discard log', () => {
  it('wants a reason and a method', async () => {
    const mouse = await addMouse()
    await expect(
      as(db, A2, () => q(`insert into mouse_discards (id, mouse_id, happened_on, reason, method) values ($1, $2, current_date, '', 'Schedule 1')`, [uuid(), mouse])),
    ).rejects.toThrow(/check constraint|violates/)
  })

  it('cannot be rewritten or removed', async () => {
    const mouse = await addMouse()
    const line = await addDiscard(mouse)
    const changed = await as(db, A2, () => q(`update mouse_discards set reason = 'Something else' where id = $1`, [line])).catch(() => ({ affectedRows: 0 }))
    expect(changed.affectedRows).toBe(0)
    const removed = await as(db, A2, () => q('delete from mouse_discards where id = $1', [line])).catch(() => ({ affectedRows: 0 }))
    expect(removed.affectedRows).toBe(0)
    expect((await as(db, A2, () => q('select reason from mouse_discards where id = $1', [line]))).rows[0].reason).toBe('Endpoint')
  })

  it('takes a correction as a second line pointing at the first', async () => {
    const mouse = await addMouse()
    const first = await addDiscard(mouse)
    const fix = await addDiscard(mouse, A2, first)
    const rows = (await as(db, A2, () => q('select id, corrects from mouse_discards order by at'))).rows
    expect(rows).toHaveLength(2)
    expect(rows.find((r) => r.id === fix)?.corrects).toBe(first)
  })

  it('is read by its owner alone, and needs two factors', async () => {
    const mouse = await addMouse()
    await addDiscard(mouse)
    expect((await as(db, B2, () => q('select reason from mouse_discards'))).rows).toEqual([])
    expect((await as(db, A1, () => q('select reason from mouse_discards'))).rows).toEqual([])
  })

  it('holds the mouse in place for good', async () => {
    const mouse = await addMouse()
    await addDiscard(mouse)
    await expect(as(db, A2, () => q('delete from mice where id = $1', [mouse]))).rejects.toThrow()
  })
})

describe('how much of the cloud this takes', () => {
  it('counts the readings and the discard log too', async () => {
    const mouse = await addMouse()
    await addCount(mouse)
    await addDiscard(mouse)
    const rows = await as(db, A2, () => q('select kind, rows from storage_usage()'))
    const kinds = rows.rows.map((r) => r.kind)
    expect(kinds).toEqual(expect.arrayContaining(['mouse_readings', 'mouse_discards']))
    expect(Number(rows.rows.find((r) => r.kind === 'mouse_readings')?.rows)).toBe(1)
    expect(Number(rows.rows.find((r) => r.kind === 'mouse_discards')?.rows)).toBe(1)
  })
})
