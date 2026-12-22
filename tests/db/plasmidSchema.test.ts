import { as, freshDb, USER_A, USER_B, type Db } from './pg'

// The plasmid and primer repository in Postgres: each user sees only their
// own, a record is retired rather than deleted, and the columns refuse
// anything that is not a sequence.

const A2 = { user: USER_A, aal: 'aal2' as const }
const B2 = { user: USER_B, aal: 'aal2' as const }
const A1 = { user: USER_A, aal: 'aal1' as const }
const uuid = () => crypto.randomUUID()

let db: Db
beforeAll(async () => {
  db = await freshDb()
})
beforeEach(async () => {
  await db.exec('truncate plasmids, primers cascade')
})

const q = (sql: string, params: unknown[] = []) => db.query<Record<string, unknown>>(sql, params)

const addPlasmid = (who = A2, name = 'pTest', sequence = 'GAATTCACGT') =>
  as(db, who, () => q(`insert into plasmids (id, name, sequence, length) values ($1, $2, $3, char_length($3))`, [uuid(), name, sequence])).then(async () => {
    const rows = await as(db, who, () => q('select id from plasmids where name = $1', [name]))
    return String(rows.rows[0].id)
  })

describe('plasmids', () => {
  it('each user sees only their own', async () => {
    await addPlasmid(A2, 'pMine')
    await addPlasmid(B2, 'pTheirs')
    expect((await as(db, A2, () => q('select name from plasmids'))).rows).toEqual([{ name: 'pMine' }])
    expect((await as(db, B2, () => q('select name from plasmids'))).rows).toEqual([{ name: 'pTheirs' }])
  })

  it('needs a verified second factor, like every other table', async () => {
    await expect(as(db, A1, () => q(`insert into plasmids (id, name) values ($1, 'pX')`, [uuid()]))).rejects.toThrow()
  })

  it('is retired in the ordinary way, and only its owner can delete it for good', async () => {
    const id = await addPlasmid()
    await as(db, A2, () => q('update plasmids set deleted_at = now() where id = $1', [id]))
    expect((await as(db, A2, () => q('select count(*) from plasmids where deleted_at is not null'))).rows[0]).toEqual({ count: 1 })
    // V2.29.0: "delete for good" in Settings → Archive really does remove the
    // row — for the owner, and for nobody else.
    await as(db, B2, () => q('delete from plasmids where id = $1', [id]))
    expect((await as(db, A2, () => q('select count(*) from plasmids'))).rows[0]).toEqual({ count: 1 })
    await as(db, A2, () => q('delete from plasmids where id = $1', [id]))
    expect((await as(db, A2, () => q('select count(*) from plasmids'))).rows[0]).toEqual({ count: 0 })
  })

  it('refuses anything that is not a sequence', async () => {
    await expect(as(db, A2, () => q(`insert into plasmids (id, name, sequence) values ($1, 'pX', 'ACGT ACGT')`, [uuid()]))).rejects.toThrow(/plasmids_sequence_check/)
    await expect(as(db, A2, () => q(`insert into plasmids (id, name, sequence) values ($1, 'pX', 'hello')`, [uuid()]))).rejects.toThrow(/plasmids_sequence_check/)
    // Ambiguity codes are a real part of a sequence, so they are allowed.
    await as(db, A2, () => q(`insert into plasmids (id, name, sequence) values ($1, 'pAmbiguous', 'ACGTRYN')`, [uuid()]))
  })

  it('wants a name, and the features it carries are its own json', async () => {
    await expect(as(db, A2, () => q(`insert into plasmids (id, name) values ($1, '')`, [uuid()]))).rejects.toThrow(/plasmids_name_check/)
    const id = await addPlasmid()
    await as(db, A2, () => q(`update plasmids set features = $2 where id = $1`, [id, JSON.stringify([{ id: 'f1', name: 'ori', kind: 'origin', start: 1, end: 20 }])]))
    const row = (await as(db, A2, () => q('select features from plasmids where id = $1', [id]))).rows[0]
    expect(JSON.parse(JSON.stringify(row.features))).toHaveLength(1)
  })

  it('can be archived, which is not the same as being deleted', async () => {
    const id = await addPlasmid()
    await as(db, A2, () => q('update plasmids set archived_at = now() where id = $1', [id]))
    const row = (await as(db, A2, () => q('select archived_at, deleted_at from plasmids where id = $1', [id]))).rows[0]
    expect(row.archived_at).not.toBeNull()
    expect(row.deleted_at).toBeNull()
  })

  it('cannot be moved to another user', async () => {
    const id = await addPlasmid()
    await as(db, A2, () => q('update plasmids set owner = $2 where id = $1', [id, USER_B]).catch(() => undefined))
    expect((await as(db, B2, () => q('select count(*) from plasmids'))).rows[0]).toEqual({ count: 0 })
  })

  it('stamps updated_at itself, so sync has something to page through', async () => {
    const id = await addPlasmid()
    const before = (await as(db, A2, () => q('select updated_at from plasmids where id = $1', [id]))).rows[0].updated_at
    await as(db, A2, () => q(`update plasmids set updated_at = '2000-01-01', notes = 'x' where id = $1`, [id]))
    const after = (await as(db, A2, () => q('select updated_at from plasmids where id = $1', [id]))).rows[0].updated_at
    expect(new Date(String(after)).getTime()).toBeGreaterThanOrEqual(new Date(String(before)).getTime())
  })
})

describe('primers', () => {
  const addPrimer = (who = A2, name = 'oVK1', sequence = 'ACGTACGTAGCTAGCTAGCT') =>
    as(db, who, () => q(`insert into primers (id, name, sequence, direction, tm) values ($1, $2, $3, 'fwd', 58.2)`, [uuid(), name, sequence]))

  it('belong to their owner alone', async () => {
    await addPrimer(A2, 'mine')
    await addPrimer(B2, 'theirs')
    expect((await as(db, A2, () => q('select name from primers'))).rows).toEqual([{ name: 'mine' }])
  })

  it('a direction is forward or reverse, and nothing else', async () => {
    await expect(as(db, A2, () => q(`insert into primers (id, name, direction) values ($1, 'oX', 'sideways')`, [uuid()]))).rejects.toThrow(/primers_direction_check/)
  })

  it('a melting temperature has to be a temperature', async () => {
    await expect(as(db, A2, () => q(`insert into primers (id, name, tm) values ($1, 'oX', 400)`, [uuid()]))).rejects.toThrow(/primers_tm_check/)
  })

  it('carry what was ordered: a purpose, a modification, a stock and a place', async () => {
    const id = uuid()
    await as(db, A2, () =>
      q(
        `insert into primers (id, name, sequence, purpose, modification, vendor, order_ref, stock_um, location, ordered_at, arrived_at)
         values ($1, 'oOrdered', 'ACGTACGTAGCTAGCTAGCT', 'sequencing', $2, 'IDT', 'ORD-7', 100, 'Freezer 2, box B, A3', '2026-11-02', '2026-11-06')`,
        [id, "5' phosphate"],
      ),
    )
    const row = (await as(db, A2, () => q('select purpose, stock_um, location from primers where id = $1', [id]))).rows[0]
    expect(row).toMatchObject({ purpose: 'sequencing', location: 'Freezer 2, box B, A3' })
    expect(Number(row.stock_um)).toBe(100)
  })

  it('refuse a purpose nobody uses and a stock that is not a concentration', async () => {
    await expect(as(db, A2, () => q(`insert into primers (id, name, purpose) values ($1, 'oX', 'vibes')`, [uuid()]))).rejects.toThrow(/primers_purpose_check/)
    await expect(as(db, A2, () => q(`insert into primers (id, name, stock_um) values ($1, 'oX', -5)`, [uuid()]))).rejects.toThrow(/primers_stock_um_check/)
  })

  it('are archived before they are deleted, and an archived one is still the owner\'s', async () => {
    await addPrimer(A2, 'oOld')
    await as(db, A2, () => q(`update primers set archived_at = now() where name = 'oOld'`))
    const rows = (await as(db, A2, () => q('select archived_at from primers'))).rows
    expect(rows[0].archived_at).not.toBeNull()
  })

  it('point at plasmids by id, so one primer can serve several', async () => {
    const a = await addPlasmid(A2, 'pOne')
    const b = await addPlasmid(A2, 'pTwo')
    await as(db, A2, () => q(`insert into primers (id, name, sequence, plasmid_ids) values ($1, 'oBoth', 'ACGTACGTAGCTAGCTAGCT', $2)`, [uuid(), [a, b]]))
    const row = (await as(db, A2, () => q(`select plasmid_ids from primers where name = 'oBoth'`))).rows[0]
    expect(String(row.plasmid_ids)).toContain(a)
  })
})
