import { LocalCache } from '../../src/storage/cache'
import { FolderStore } from '../../src/storage/folder/folderStore'
import { Storage } from '../../src/storage/storage'
import { as, freshDb, USER_A, USER_B, type Db } from '../db/pg'
import { FakeDirHandle, FakeDisk, memoryHandleStore } from '../fakes/fakeFs'
import { PgliteRemote } from '../fakes/pgliteRemote'

// The same Mac ↔ phone round trip, but the server is real Postgres running
// the migration, so the triggers and RLS judge every write the app sends.

let db: Db
let n = 0
beforeAll(async () => {
  db = await freshDb()
})

async function devices(user = USER_A) {
  const remote = new PgliteRemote(db, user)
  const disk = new FakeDisk()
  disk.mkdir('Lab')
  const macCache = await LocalCache.open(`pg-mac-${n++}`)
  const macFolder = new FolderStore(memoryHandleStore(), { supported: true, picker: async () => new FakeDirHandle(disk, 'Lab') })
  const mac = new Storage(macCache, macFolder, remote)
  await macFolder.connect()
  const phone = new Storage(
    await LocalCache.open(`pg-phone-${n++}`),
    new FolderStore(memoryHandleStore(), { supported: false, picker: async () => Promise.reject(new Error()) }),
    remote,
  )
  await phone.start()
  return { mac, phone, disk, remote }
}

const id = () => crypto.randomUUID()

it('protocol from the folder → phone run → lab book file, through real Postgres', async () => {
  const { mac, phone, disk } = await devices()
  const v = id()
  disk.write(`Lab/protocols/${v}.json`, JSON.stringify({ id: v, template_id: id(), version_no: 1, name: 'Giemsa smear', tags: [], modules: [{ type: 'text' }], schema_version: 1, locked: true }))
  expect(await mac.syncNow()).toMatchObject({ pushed: 1, rejected: 0 })

  await phone.syncNow()
  const [version] = await phone.list('protocol_versions')
  expect(version.data.name).toBe('Giemsa smear')

  const run = id()
  await phone.save('runs', { id: run, protocol_version_id: v, protocol_snapshot: version.data, status: 'running', started_at: new Date().toISOString() })
  await phone.save('run_entries', { id: id(), run_id: run, kind: 'note', body: { text: 'stain 15 min' }, recorded_at: new Date().toISOString() })
  expect(await phone.syncNow()).toMatchObject({ pushed: 2, rejected: 0 })

  await mac.syncNow()
  const book = JSON.parse(disk.read(`Lab/lab-book/runs/${run}.json`)!)
  expect(book.run.protocol_snapshot.name).toBe('Giemsa smear')
  expect(book.entries[0].body.text).toBe('stain 15 min')
  expect(book.run.owner).toBeUndefined() // server columns stay out of the files
})

it('Postgres refuses to change a locked protocol; the app sets the change aside and keeps going', async () => {
  const { mac, disk } = await devices()
  const v = id()
  const base = { id: v, template_id: id(), version_no: 1, name: 'Sorbitol sync', tags: [], modules: [], schema_version: 1, locked: true }
  disk.write(`Lab/protocols/${v}.json`, JSON.stringify(base))
  await mac.syncNow()
  disk.write(`Lab/protocols/${v}.json`, JSON.stringify({ ...base, name: 'Sorbitol sync (edited)' }))
  const res = await mac.syncNow()
  expect(res).toMatchObject({ pushed: 0, rejected: 1 })
  expect((await mac.cache.failed())[0].lastError).toMatch(/locked/)
  const server = await db.query<{ name: string }>('select name from protocol_versions where id = $1', [v])
  expect(server.rows[0].name).toBe('Sorbitol sync')
})

it("Postgres refuses to rewrite a run's snapshot", async () => {
  const { phone } = await devices()
  const run = id()
  await phone.save('runs', { id: run, protocol_snapshot: { name: 'A' }, status: 'running', started_at: '2026-11-29T09:00:00Z' })
  await phone.syncNow()
  await phone.save('runs', { id: run, protocol_snapshot: { name: 'B' }, status: 'running', started_at: '2026-11-29T09:00:00Z' })
  expect(await phone.syncNow()).toMatchObject({ rejected: 1 })
  await phone.save('runs', { id: run, protocol_snapshot: { name: 'A' }, status: 'finished', started_at: '2026-11-29T09:00:00Z' })
})

it("another user's devices never see this user's data", async () => {
  const a = await devices(USER_A)
  a.disk.write('Lab/todos/' + 'x.json', '{}') // ignored: id does not match
  const t = id()
  a.disk.write(`Lab/todos/${t}.json`, JSON.stringify({ id: t, title: 'A only' }))
  await a.mac.syncNow()
  const b = await devices(USER_B)
  await b.phone.syncNow()
  expect(await b.phone.list('tasks')).toEqual([])
  const count = await as(db, { user: USER_B }, () => db.query<{ n: number }>('select count(*)::int as n from tasks'))
  expect(count.rows[0].n).toBe(0)
})
