import { beforeEach, describe, expect, it } from 'vitest'
import { LocalCache } from '../../src/storage/cache'
import { FolderStore } from '../../src/storage/folder/folderStore'
import { Storage } from '../../src/storage/storage'
import { freshDb, USER_A, USER_B, type Db } from '../db/pg'
import { FakeDirHandle, FakeDisk, memoryHandleStore } from '../fakes/fakeFs'
import { PgliteRemote } from '../fakes/pgliteRemote'

// The lab library between two Macs with a folder each, through real Postgres:
// what B sees of A, and above all what never ends up in B's folder.

const LAB = '10000000-0000-4000-8000-000000000001'
let db: Db
let n = 0
const id = () => crypto.randomUUID()

async function mac(user: string) {
  const disk = new FakeDisk()
  disk.mkdir('Lab')
  const cache = await LocalCache.open(`lab-${n++}`)
  const folder = new FolderStore(memoryHandleStore(), { supported: true, picker: async () => new FakeDirHandle(disk, 'Lab') })
  const s = new Storage(cache, folder, new PgliteRemote(db, user))
  await folder.connect()
  const files = () => disk.files()
  return { s, cache, disk, files, names: async (kind: 'plasmids' | 'reagents' | 'reagent_lots' | 'protocol_versions', lab = true) => (await cache.list(kind, { lab })).map((r) => String(r.data.name ?? r.data.lot_no)).sort() }
}
type Mac = Awaited<ReturnType<typeof mac>>
let a: Mac
let b: Mac

beforeEach(async () => {
  db = await freshDb()
  await db.exec(`insert into labs (id, name) values ('${LAB}', 'Lab'); insert into lab_members (user_id, lab_id) values ('${USER_A}', '${LAB}'), ('${USER_B}', '${LAB}');
    insert into admins values ('${USER_A}')`)
  a = await mac(USER_A)
  b = await mac(USER_B)
})

const plasmid = async (m: Mac, name: string) => {
  const p = id()
  await m.s.save('plasmids', { id: p, name })
  await m.s.syncNow()
  return p
}
const share = async (m: Mac, kind: 'plasmids' | 'reagents' | 'protocol_versions', ids: string[], on = true) => {
  await m.s.lab!.share(kind, ids, on)
  await m.s.syncNow()
}

describe('the lab library on two computers', () => {
  it('brings a shared item, keeps it out of the folder and out of your own list', async () => {
    const p = await plasmid(a, 'pLab')
    await plasmid(a, 'pPrivate')
    await share(a, 'plasmids', [p])
    await b.s.syncNow()
    expect(await b.names('plasmids')).toEqual(['pLab'])
    expect(await b.names('plasmids', false)).toEqual([])
    expect(b.files().some((f) => f.includes(p))).toBe(false)
    await b.s.onFolderConnected()
    expect(b.files().some((f) => f.includes(p))).toBe(false)
    expect((await a.cache.get('plasmids', p))?.lab).toBe(LAB)
    expect((await a.cache.get('plasmids', p))?.owner).toBeUndefined()
  })

  it('sends a labmate\'s edit back to the owner\'s folder', async () => {
    const p = await plasmid(a, 'pOld')
    await share(a, 'plasmids', [p])
    await b.s.syncNow()
    await b.s.save('plasmids', { id: p, name: 'pNew' })
    expect(await b.s.syncNow()).toMatchObject({ rejected: 0 })
    await a.s.syncNow()
    expect(await a.names('plasmids', false)).toEqual(['pNew'])
    const file = a.files().find((f) => f.endsWith(`plasmids/${p}.json`))!
    expect(a.disk.read(file)).toContain('pNew')
    expect(b.files().some((f) => f.includes(p))).toBe(false)
  })

  it('takes an item away again when it leaves the library, and one that comes later still arrives', async () => {
    const p = await plasmid(a, 'p1')
    const q = await plasmid(a, 'p2')
    await share(a, 'plasmids', [p])
    await b.s.syncNow()
    await share(a, 'plasmids', [p], false)
    await share(a, 'plasmids', [q])
    await b.s.syncNow()
    expect(await b.names('plasmids')).toEqual(['p2'])
    expect(await a.names('plasmids')).toEqual(['p1', 'p2'])
  })

  it('clears the library from the device when you leave the lab, and keeps your own', async () => {
    await share(a, 'plasmids', [await plasmid(a, 'pA')])
    await plasmid(b, 'pB')
    await b.s.syncNow()
    expect(await b.names('plasmids')).toEqual(['pA', 'pB'])
    await db.query('delete from lab_members where user_id = $1', [USER_B])
    await b.s.syncNow()
    expect(await b.names('plasmids')).toEqual(['pB'])
  })

  it('gives a lot opened by a labmate to the reagent\'s owner', async () => {
    const r = id()
    await a.s.save('reagents', { id: r, name: 'Tris' })
    await a.s.syncNow()
    await share(a, 'reagents', [r])
    await b.s.syncNow()
    const lot = id()
    await b.s.save('reagent_lots', { id: lot, reagent_id: r, lot_no: 'L-7' })
    expect(await b.s.syncNow()).toMatchObject({ rejected: 0 })
    await a.s.syncNow()
    expect(await a.names('reagent_lots', false)).toEqual(['L-7'])
    expect((await a.cache.get('reagent_lots', lot))?.addedBy).toBe(USER_B)
    // The one who opened it may take it back; the reagent itself they may not remove.
    await b.s.syncNow()
    await b.s.save('reagent_lots', { id: lot, reagent_id: r, lot_no: 'L-7', deleted_at: new Date().toISOString() })
    expect(await b.s.syncNow()).toMatchObject({ rejected: 0 })
    await expect(b.s.save('reagents', { id: r, name: 'Tris', deleted_at: new Date().toISOString() })).rejects.toThrow(/Only they or an admin/)
    await expect(b.s.purge('reagents', [r])).rejects.toThrow(/Only its owner/)
  })

  it('follows the lab\'s rule on who edits', async () => {
    await db.exec(`update labs set edit_rule = 'adder'`)
    const p = await plasmid(a, 'pA')
    await share(a, 'plasmids', [p])
    await b.s.syncNow()
    await expect(b.s.save('plasmids', { id: p, name: 'x' })).rejects.toThrow(/only whoever added/)
    const own = await plasmid(b, 'pB')
    await share(b, 'plasmids', [own])
    await a.s.syncNow()
    await a.s.save('plasmids', { id: own, name: 'by admin' })
    expect(await a.s.syncNow()).toMatchObject({ rejected: 0 })
  })

  it('never stands in the way of your own sync', async () => {
    const m = await mac(USER_B)
    m.s.lab!.remote.state = () => Promise.reject(new Error('labs are down'))
    await m.s.save('plasmids', { id: id(), name: 'pB' })
    expect(await m.s.syncNow()).toMatchObject({ pushed: 1, rejected: 0, offline: false })
    m.s.lab!.remote.state = async () => null
    await m.s.syncNow()
    expect(await m.s.lab!.state()).toBeUndefined()
  })
})
