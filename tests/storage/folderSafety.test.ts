import { LocalCache } from '../../src/storage/cache'
import { BULK_DELETE_LIMIT } from '../../src/storage/folderMirror'
import { BadPathError, FileTooLargeError, FolderStore, HISTORY_KEEP, MAX_BINARY_BYTES, MAX_FILE_BYTES } from '../../src/storage/folder/folderStore'
import { Storage } from '../../src/storage/storage'
import { MemoryRemote } from '../../src/storage/sync/memoryRemote'
import type { RemoteStore } from '../../src/storage/sync/remote'
import { FakeDirHandle, FakeDisk, memoryHandleStore } from '../fakes/fakeFs'

// The browser grants the folder to the whole app, so the app itself has to
// limit what it touches, keep what it overwrites, and not let bad data from
// the server (or an accident in Finder) empty the lab book.

const ROOT = 'iCloud/Lab'
let n = 0
let clock = Date.parse('2026-11-30T10:00:00Z')
const tick = () => new Date((clock += 1000))

async function connected(disk = new FakeDisk()) {
  disk.mkdir(ROOT)
  disk.write('iCloud/private-notes.json', '{"secret":true}')
  const store = new FolderStore(memoryHandleStore(), { supported: true, picker: async () => new FakeDirHandle(disk, ROOT), newId: () => 'lab-1', now: tick })
  await store.connect()
  return { store, disk }
}

describe('the folder layer only touches what it should', () => {
  it.each([
    ['../private-notes.json', 'climbs out'],
    ['protocols/../../private-notes.json', 'climbs out'],
    ['Documents/a.json', 'not an Axolotl folder'],
    ['protocols/a.txt', 'not .json'],
    ['protocols/.hidden.json', 'hidden file'],
    ['protocols/a b.json', 'space'],
    ['protocols/a\\b.json', 'backslash'],
    ['/protocols/a.json', 'absolute'],
    ['protocols//a.json', 'empty part'],
    ['protocols', 'a folder, not a file'],
    ['a/b/c/d/e/f/g.json', 'too deep'],
  ])('refuses %s (%s)', async (path) => {
    const { store, disk } = await connected()
    await expect(store.writeText(path, '{}')).rejects.toBeInstanceOf(BadPathError)
    await expect(store.readText(path)).rejects.toBeInstanceOf(BadPathError)
    await expect(store.remove(path)).rejects.toBeInstanceOf(BadPathError)
    expect(disk.read('iCloud/private-notes.json')).toBe('{"secret":true}')
  })

  it('refuses to list anything outside its own folders', async () => {
    const { store } = await connected()
    await expect(store.list('..')).rejects.toBeInstanceOf(BadPathError)
    await expect(store.list('Documents')).rejects.toBeInstanceOf(BadPathError)
  })

  it('neither writes nor reads a file over the size limit', async () => {
    const { store, disk } = await connected()
    const big = 'x'.repeat(MAX_FILE_BYTES + 1)
    await expect(store.writeText('protocols/big.json', big)).rejects.toBeInstanceOf(FileTooLargeError)
    disk.write(`${ROOT}/protocols/big.json`, big)
    await expect(store.readText('protocols/big.json')).rejects.toBeInstanceOf(FileTooLargeError)
  })
})

describe('earlier versions are kept', () => {
  it('an overwrite keeps the old content in .labcompanion/history', async () => {
    const { store } = await connected()
    await store.writeText('todos/t1.json', '{"v":1}')
    await store.writeText('todos/t1.json', '{"v":2}')
    await store.writeText('todos/t1.json', '{"v":2}') // unchanged: no new copy
    const versions = await store.history('todos/t1.json')
    expect(versions).toHaveLength(1)
    expect(versions[0]).toMatch(/^\.labcompanion\/history\/todos\/t1\/2026-.*\.json$/)
    expect(await store.readText(versions[0])).toBe('{"v":1}')
  })

  it('a delete keeps the last content', async () => {
    const { store, disk } = await connected()
    await store.writeText('todos/t1.json', '{"v":1}')
    await store.remove('todos/t1.json')
    expect(disk.read(`${ROOT}/todos/t1.json`)).toBeUndefined()
    const [last] = await store.history('todos/t1.json')
    expect(await store.readText(last)).toBe('{"v":1}')
  })

  it(`keeps the newest ${HISTORY_KEEP} copies of each file`, async () => {
    const { store } = await connected()
    for (let v = 0; v <= HISTORY_KEEP + 3; v++) await store.writeText('lab-book/runs/r1.json', `{"v":${v}}`)
    const versions = await store.history('lab-book/runs/r1.json')
    expect(versions).toHaveLength(HISTORY_KEEP)
    expect(await store.readText(versions[0])).toBe(`{"v":${HISTORY_KEEP + 2}}`)
  })
})

// ------------------------------------------------------------------ mirror

async function mac(remote: RemoteStore) {
  const disk = new FakeDisk()
  disk.mkdir(ROOT)
  const cache = await LocalCache.open(`safety-mac-${n++}`)
  const folder = new FolderStore(memoryHandleStore(), { supported: true, picker: async () => new FakeDirHandle(disk, ROOT), newId: () => 'lab-1', now: tick })
  const storage = new Storage(cache, folder, remote)
  await folder.connect()
  await storage.onFolderConnected()
  return { storage, disk, write: (p: string, v: unknown) => disk.write(`${ROOT}/${p}`, JSON.stringify(v)) }
}

async function phone(remote: RemoteStore) {
  const cache = await LocalCache.open(`safety-phone-${n++}`)
  const storage = new Storage(cache, new FolderStore(memoryHandleStore(), { supported: false, picker: async () => Promise.reject(new Error()) }), remote)
  await storage.start()
  return storage
}

const MANY = BULK_DELETE_LIMIT + 1
const ids = Array.from({ length: MANY }, (_, i) => `t${i}`)

async function macWithTodos(remote: RemoteStore) {
  const m = await mac(remote)
  for (const id of ids) m.write(`todos/${id}.json`, { id, title: `Task ${id}` })
  await m.storage.syncNow()
  return m
}

describe('data from the server cannot choose a file name', () => {
  it('a record whose id is a path is never written', async () => {
    const remote = new MemoryRemote()
    const m = await mac(remote)
    await remote.upsert('tasks', { id: '../../private-notes', title: 'evil' })
    await remote.upsert('runs', { id: 'r1/../../x', protocol_snapshot: {}, status: 'running', started_at: '2026-11-30T09:00:00Z' })
    await m.storage.syncNow()
    expect(m.disk.files().filter((f) => !f.includes('/.labcompanion/'))).toEqual([])
  })

  it('a file whose id is not a plain name is reported, not imported', async () => {
    const m = await mac(new MemoryRemote())
    m.write('todos/a.b.json', { id: 'a.b', title: 'x' })
    await m.storage.syncNow()
    expect(m.storage.lastImport!.problems).toEqual(['todos/a.b.json: the id may only hold letters, digits, - and _'])
  })
})

describe('many deletions at once wait for a yes', () => {
  it(`up to ${BULK_DELETE_LIMIT} deletions from another device just happen`, async () => {
    const remote = new MemoryRemote()
    const m = await macWithTodos(remote)
    const p = await phone(remote)
    await p.syncNow()
    for (const id of ids.slice(0, BULK_DELETE_LIMIT)) await p.cache.remove('tasks', id)
    await p.syncNow()
    await m.storage.syncNow()
    expect(m.storage.held).toBeNull()
    expect(m.disk.files(`${ROOT}/todos`)).toEqual([`${ROOT}/todos/${ids[MANY - 1]}.json`])
  })

  it('more than that from the server are held; "Keep them" publishes them again', async () => {
    const remote = new MemoryRemote()
    const m = await macWithTodos(remote)
    const p = await phone(remote)
    await p.syncNow()
    for (const id of ids) await p.cache.remove('tasks', id)
    await p.syncNow()

    await m.storage.syncNow()
    expect(m.storage.held).toMatchObject({ source: 'server', items: expect.arrayContaining([{ kind: 'tasks', id: 't0' }]) })
    expect(m.disk.files(`${ROOT}/todos`)).toHaveLength(MANY)

    await m.storage.resolveHeld('undo')
    await m.storage.syncNow()
    await p.syncNow()
    expect(m.storage.held).toBeNull()
    expect(await p.list('tasks')).toHaveLength(MANY)
  })

  it('"Remove" removes them, and the old content stays in the history', async () => {
    const remote = new MemoryRemote()
    const m = await macWithTodos(remote)
    const p = await phone(remote)
    await p.syncNow()
    for (const id of ids) await p.cache.remove('tasks', id)
    await p.syncNow()
    await m.storage.syncNow()

    await m.storage.resolveHeld('apply')
    expect(m.disk.files(`${ROOT}/todos`)).toEqual([])
    const [copy] = await m.storage.folder.history('todos/t0.json')
    expect(JSON.parse((await m.storage.folder.readText(copy))!)).toMatchObject({ title: 'Task t0' })
  })

  it('many files vanishing from the folder are held; "Put them back" restores them', async () => {
    const remote = new MemoryRemote()
    const m = await macWithTodos(remote)
    for (const id of ids) m.disk.remove(`${ROOT}/todos/${id}.json`)
    await m.storage.syncNow()
    expect(m.storage.lastImport).toMatchObject({ removed: 0, held: MANY })
    expect(m.storage.held).toMatchObject({ source: 'folder' })
    const p = await phone(remote)
    await p.syncNow()
    expect(await p.list('tasks')).toHaveLength(MANY) // nothing was retired on the server

    await m.storage.resolveHeld('undo')
    expect(m.disk.files(`${ROOT}/todos`)).toHaveLength(MANY)
  })

  it('"Delete everywhere" then retires them on the other devices', async () => {
    const remote = new MemoryRemote()
    const m = await macWithTodos(remote)
    for (const id of ids) m.disk.remove(`${ROOT}/todos/${id}.json`)
    await m.storage.syncNow()
    await m.storage.resolveHeld('apply')
    await m.storage.syncNow()
    const p = await phone(remote)
    await p.syncNow()
    expect(await p.list('tasks')).toHaveLength(0)
  })
})

describe('attachments are the one exception to "only .json"', () => {
  const png = () => new Blob([new Uint8Array([137, 80, 78, 71, 1, 2, 3])], { type: 'image/png' })

  it('writes an image and reads its bytes back', async () => {
    const { store, disk } = await connected()
    await store.writeBinary('attachments/files/0001-20261130-001-blot.png', png())
    expect(disk.bytesOf(`${ROOT}/attachments/files/0001-20261130-001-blot.png`)).toEqual(new Uint8Array([137, 80, 78, 71, 1, 2, 3]))
    const back = await store.readBinary('attachments/files/0001-20261130-001-blot.png')
    expect(new Uint8Array(await back!.arrayBuffer())).toEqual(new Uint8Array([137, 80, 78, 71, 1, 2, 3]))
    expect(await store.readBinary('attachments/files/0001-20261130-002-blot.png')).toBeNull()
  })

  it('never overwrites one, so a name clash is an error rather than a loss', async () => {
    const { store } = await connected()
    await store.writeBinary('attachments/files/a-001-blot.png', png())
    await expect(store.writeBinary('attachments/files/a-001-blot.png', png())).rejects.toThrow(BadPathError)
  })

  it('refuses anything that is not an image or a PDF, and anywhere else', async () => {
    const { store } = await connected()
    await expect(store.writeBinary('attachments/files/evil.svg', png())).rejects.toThrow(BadPathError)
    await expect(store.writeBinary('attachments/files/evil.json', png())).rejects.toThrow(BadPathError)
    await expect(store.writeBinary('protocols/sneak.png', png())).rejects.toThrow(BadPathError)
    await expect(store.writeBinary('attachments/deeper/in/here.png', png())).rejects.toThrow(BadPathError)
  })

  it('a plasmid map or sequence file goes in plasmids/files, and nothing else does', async () => {
    const { store, disk } = await connected()
    await store.writeBinary('plasmids/files/pglow-20261202-ab12.gb', new Blob(['LOCUS pGlow'], { type: 'text/plain' }))
    expect(new TextDecoder().decode(disk.bytesOf(`${ROOT}/plasmids/files/pglow-20261202-ab12.gb`))).toContain('LOCUS')
    await store.writeBinary('plasmids/files/map.png', png())
    // A record is still a record: .json stays out of here, and a GenBank
    // file stays out of the attachments folder.
    await expect(store.writeBinary('plasmids/files/sneak.json', png())).rejects.toThrow(BadPathError)
    await expect(store.writeBinary('attachments/files/pglow.gb', png())).rejects.toThrow(BadPathError)
    await expect(store.writeBinary('plasmids/sneak.png', png())).rejects.toThrow(BadPathError)
  })

  it('holds the larger limit of its own', async () => {
    const { store } = await connected()
    const big = new Blob([new Uint8Array(MAX_BINARY_BYTES + 1)], { type: 'image/png' })
    await expect(store.writeBinary('attachments/files/huge.png', big)).rejects.toThrow(FileTooLargeError)
    // A record is still held to the smaller one.
    await expect(store.writeText('projects/a.json', 'x'.repeat(MAX_FILE_BYTES + 1))).rejects.toThrow(FileTooLargeError)
  })
})
