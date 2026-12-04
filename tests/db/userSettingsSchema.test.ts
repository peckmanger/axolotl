import { as, freshDb, USER_A, USER_B, type Db } from './pg'

// Settings that sync (working hours): each user sees only their own, the
// second factor is needed, and a setting is retired rather than deleted.

const A2 = { user: USER_A, aal: 'aal2' as const }
const B2 = { user: USER_B, aal: 'aal2' as const }
const A1 = { user: USER_A, aal: 'aal1' as const }
const uuid = () => crypto.randomUUID()

let db: Db
beforeAll(async () => {
  db = await freshDb()
})
beforeEach(async () => {
  await db.exec('truncate user_settings cascade')
})

const q = (sql: string, params: unknown[] = []) => db.query<Record<string, unknown>>(sql, params)
const put = (who: typeof A2 | typeof A1, value: object) => as(db, who, () => q(`insert into user_settings (id, key, value) values ($1, 'working_hours', $2)`, [uuid(), JSON.stringify(value)]))

describe('user_settings', () => {
  it('each user sees only their own', async () => {
    await put(A2, { start: '08:00' })
    await put(B2, { start: '10:00' })
    expect((await as(db, A2, () => q(`select value->>'start' as start from user_settings`))).rows).toEqual([{ start: '08:00' }])
    expect((await as(db, B2, () => q(`select value->>'start' as start from user_settings`))).rows).toEqual([{ start: '10:00' }])
  })

  it('needs a verified second factor', async () => {
    await expect(put(A1, {})).rejects.toThrow()
  })

  it('is retired, never deleted, and keys are plain words', async () => {
    await put(A2, {})
    await expect(as(db, A2, () => q('delete from user_settings'))).rejects.toThrow(/permission denied/)
    await expect(as(db, A2, () => q(`insert into user_settings (id, key) values ($1, 'Bad Key!')`, [uuid()]))).rejects.toThrow(/user_settings_key_check/)
  })
})
