import { as, freshDb, USER_A, type Db } from './pg'

// Postgres refuses any change to a signed experiment except an appended correction.

const A2 = { user: USER_A, aal: 'aal2' as const }
let db: Db
beforeAll(async () => {
  db = await freshDb()
})
const q = (sql: string, params: unknown[] = []) => as(db, A2, () => db.query<Record<string, unknown>>(sql, params))
const corr = (reason = 'Typo', text = '10 µM') => ({
  id: crypto.randomUUID(),
  at: '2026-12-05T09:00:00Z',
  author: 'a@x.org',
  reason,
  text,
})

async function signed() {
  const id = crypto.randomUUID()
  await q(`insert into experiments (id, project_id, code, name, results) values ($1, $2, '0001-0000-0001', 'Sync', 'Worked.')`, [id, crypto.randomUUID()])
  await q(`update experiments set results = 'Worked well.' where id = $1`, [id]) // unsigned: free to edit
  await q(`update experiments set signed_at = now(), signed_by = 'a@x.org', status = 'done' where id = $1`, [id])
  return id
}

describe('signed experiments', () => {
  it('cannot be edited, deleted-by-flag or unsigned', async () => {
    const id = await signed()
    await expect(q(`update experiments set results = 'Changed' where id = $1`, [id])).rejects.toThrow(/signed/)
    await expect(q(`update experiments set deleted_at = now() where id = $1`, [id])).rejects.toThrow(/signed/)
    await expect(q(`update experiments set signed_at = null where id = $1`, [id])).rejects.toThrow(/signed/)
  })

  it('take corrections, appended only, each with time, author, reason and text', async () => {
    const id = await signed()
    const first = corr()
    await q(`update experiments set corrections = $2::jsonb where id = $1`, [id, JSON.stringify([first])])
    const second = corr('Wrong date', 'Ran on the 4th')
    await q(`update experiments set corrections = $2::jsonb where id = $1`, [id, JSON.stringify([first, second])])
    await expect(q(`update experiments set corrections = $2::jsonb where id = $1`, [id, JSON.stringify([second])])).rejects.toThrow(/only be added/)
    await expect(q(`update experiments set corrections = $2::jsonb where id = $1`, [id, JSON.stringify([{ ...first, text: 'edited' }, second])])).rejects.toThrow(/only be added/)
    await expect(q(`update experiments set corrections = $2::jsonb where id = $1`, [id, JSON.stringify([first, second, corr('')])])).rejects.toThrow(/reason/)
    const row = (await q('select results, corrections from experiments where id = $1', [id])).rows[0]
    expect(row.results).toBe('Worked well.')
    expect((row.corrections as unknown[]).length).toBe(2)
  })

  it('can still leave the cloud (offloading): the folder keeps it', async () => {
    const id = await signed()
    expect((await q('delete from experiments where id = $1', [id])).affectedRows).toBe(1)
  })
})
