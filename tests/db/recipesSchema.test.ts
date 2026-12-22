import { as, freshDb, USER_A, USER_B, type Db } from './pg'

// The recipe book's table (V2.26.0): private to its owner, needs the second
// factor, refuses nonsense, and can be deleted for good only from the
// archive, by its owner.

const A2 = { user: USER_A, aal: 'aal2' as const }
const B2 = { user: USER_B, aal: 'aal2' as const }
const A1 = { user: USER_A, aal: 'aal1' as const }
const uuid = () => crypto.randomUUID()

let db: Db
beforeAll(async () => {
  db = await freshDb()
})
beforeEach(async () => {
  await db.exec('truncate recipes cascade')
})

const q = (sql: string, params: unknown[] = []) => db.query<Record<string, unknown>>(sql, params)
const add = (who: typeof A2 | typeof A1 = A2, name = 'Complete medium', extra: Record<string, unknown> = {}) => {
  const id = uuid()
  const cols = { id, name, ...extra }
  const keys = Object.keys(cols)
  return as(db, who, () =>
    q(`insert into recipes (${keys.join(', ')}) values (${keys.map((_, i) => `$${i + 1}`).join(', ')})`, Object.values(cols)),
  ).then(() => id)
}

describe('recipes', () => {
  it('each user sees only their own', async () => {
    await add(A2, 'Mine')
    await add(B2, 'Theirs')
    expect((await as(db, A2, () => q('select name from recipes'))).rows).toEqual([{ name: 'Mine' }])
    expect((await as(db, B2, () => q('select name from recipes'))).rows).toEqual([{ name: 'Theirs' }])
  })

  it('needs a verified second factor, like every other table', async () => {
    await expect(add(A1)).rejects.toThrow()
  })

  it('refuses a kind it does not know, an empty name and a volume of nothing', async () => {
    await expect(add(A2, 'x', { kind: 'potion' })).rejects.toThrow(/kind_check/)
    await expect(add(A2, '')).rejects.toThrow(/name_check/)
    await expect(add(A2, 'x', { volume: 0 })).rejects.toThrow(/volume_check/)
    await expect(add(A2, 'x', { volume_unit: 'gallons' })).rejects.toThrow(/volume_unit_check/)
    await expect(add(A2, 'x', { components: JSON.stringify({ not: 'a list' }) })).rejects.toThrow(/components_check/)
    await expect(add(A2, 'x', { shelf_life_days: -1 })).rejects.toThrow(/shelf_life_days_check/)
  })

  it('keeps its components as json, and its tags as a list', async () => {
    const id = await add(A2, 'Wash buffer', {
      tags: '{gel,culture}',
      components: JSON.stringify([{ id: 'c1', name: 'Tris', stock: 1, final: 0.1, unit: 'M' }]),
    })
    const row = (await as(db, A2, () => q('select tags, components from recipes where id = $1', [id]))).rows[0]
    expect(row.tags).toEqual(['gel', 'culture'])
    expect(JSON.parse(JSON.stringify(row.components))).toHaveLength(1)
  })

  it('is retired in the ordinary way, and deleted for good only by its owner', async () => {
    const id = await add()
    await as(db, A2, () => q('update recipes set deleted_at = now() where id = $1', [id]))
    expect((await as(db, A2, () => q('select count(*) from recipes where deleted_at is not null'))).rows[0]).toEqual({ count: 1 })
    await as(db, B2, () => q('delete from recipes where id = $1', [id]))
    expect((await as(db, A2, () => q('select count(*) from recipes'))).rows[0]).toEqual({ count: 1 })
    await as(db, A2, () => q('delete from recipes where id = $1', [id]))
    expect((await as(db, A2, () => q('select count(*) from recipes'))).rows[0]).toEqual({ count: 0 })
  })

  it('cannot be handed to somebody else by an update', async () => {
    const id = await add()
    await as(db, A2, () => q('update recipes set owner = $1 where id = $2', [USER_B, id])).catch(() => undefined)
    expect((await q('select owner from recipes where id = $1', [id])).rows[0].owner).toBe(USER_A)
  })
})

describe('what the cloud is holding', () => {
  it('counts only your own rows, because the function runs as you', async () => {
    await add(A2, 'Mine')
    await add(B2, 'Theirs')
    const mine = (await as(db, A2, () => q(`select rows from storage_usage() where kind = 'recipes'`))).rows[0]
    const theirs = (await as(db, B2, () => q(`select rows from storage_usage() where kind = 'recipes'`))).rows[0]
    expect(Number(mine.rows)).toBe(1)
    expect(Number(theirs.rows)).toBe(1)
    const bytes = (await as(db, A2, () => q(`select bytes from storage_usage() where kind = 'recipes'`))).rows[0]
    expect(Number(bytes.bytes)).toBeGreaterThan(0)
  })
})

describe('a culture knows its parasite line', () => {
  it('carries the line from Settings, and nothing else about it', async () => {
    const id = uuid()
    await as(db, A2, () => q(`insert into culture_lines (id, name, parasite_line) values ($1, 'C1', 'falciparum')`, [id]))
    expect((await as(db, A2, () => q('select parasite_line from culture_lines where id = $1', [id]))).rows[0]).toEqual({ parasite_line: 'falciparum' })
  })
})
