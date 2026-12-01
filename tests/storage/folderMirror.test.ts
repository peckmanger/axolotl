import { LocalCache } from '../../src/storage/cache'
import { FolderStore, FolderUnavailableError } from '../../src/storage/folder/folderStore'
import { ReadOnlyOnThisDeviceError, Storage } from '../../src/storage/storage'
import { MemoryRemote } from '../../src/storage/sync/memoryRemote'
import type { RemoteStore } from '../../src/storage/sync/remote'
import { FakeDirHandle, FakeDisk, memoryHandleStore } from '../fakes/fakeFs'

// "Mac folder is the master, phone is a run-time view", end to end:
// a Mac with an iCloud folder and a phone without one, sharing one server.

let n = 0
const ROOT = 'iCloud/Lab'

async function mac(remote: RemoteStore, disk = new FakeDisk()) {
  disk.mkdir(ROOT)
  const cache = await LocalCache.open(`mirror-mac-${n++}`)
  const folder = new FolderStore(memoryHandleStore(), { supported: true, picker: async () => new FakeDirHandle(disk, ROOT), newId: () => 'lab-1' })
  const storage = new Storage(cache, folder, remote)
  await folder.connect()
  await storage.onFolderConnected()
  const file = (p: string) => disk.read(`${ROOT}/${p}`)
  const json = (p: string) => JSON.parse(file(p) ?? 'null')
  return { storage, disk, cache, file, json, write: (p: string, v: unknown) => disk.write(`${ROOT}/${p}`, typeof v === 'string' ? v : JSON.stringify(v)) }
}

async function phone(remote: RemoteStore) {
  const cache = await LocalCache.open(`mirror-phone-${n++}`)
  const folder = new FolderStore(memoryHandleStore(), { supported: false, picker: async () => Promise.reject(new Error()) })
  const storage = new Storage(cache, folder, remote)
  await storage.start()
  return { storage, cache }
}

const protocol = { id: 'v1', template_id: 'tpl1', version_no: 1, name: 'Sorbitol sync', modules: [{ type: 'timer', minutes: 10 }], locked: true }

describe('Mac → phone: the folder is published', () => {
  it('a protocol file in the folder reaches the phone', async () => {
    const remote = new MemoryRemote()
    const m = await mac(remote)
    m.write('protocols/v1.json', protocol)
    await m.storage.syncNow()
    const p = await phone(remote)
    await p.storage.syncNow()
    expect((await p.storage.list('protocol_versions')).map((r) => r.data.name)).toEqual(['Sorbitol sync'])
  })

  it('an unchanged file is not sent again', async () => {
    const remote = new MemoryRemote()
    const m = await mac(remote)
    m.write('protocols/v1.json', protocol)
    await m.storage.syncNow()
    expect((await m.storage.syncNow()).pushed).toBe(0)
  })

  it('deleting a file on the Mac retires it on the phone', async () => {
    const remote = new MemoryRemote()
    const m = await mac(remote)
    m.write('todos/t1.json', { id: 't1', title: 'Order FBS' })
    await m.storage.syncNow()
    const p = await phone(remote)
    await p.storage.syncNow()
    expect(await p.storage.list('tasks')).toHaveLength(1)
    m.disk.remove(`${ROOT}/todos/t1.json`)
    expect(m.storage.lastImport).toBeTruthy()
    await m.storage.syncNow()
    expect(m.storage.lastImport!.removed).toBe(1)
    await p.storage.syncNow()
    expect(await p.storage.list('tasks')).toHaveLength(0)
  })

  it('bad files are reported, not imported', async () => {
    const remote = new MemoryRemote()
    const m = await mac(remote)
    m.write('protocols/broken.json', '{ not json')
    m.write('protocols/wrong-name.json', { id: 'v9' })
    await m.storage.syncNow()
    expect(m.storage.lastImport!.problems).toEqual(['protocols/broken.json: not valid JSON', 'protocols/wrong-name.json: "id" must match the file name'])
    expect(await m.storage.list('protocol_versions')).toEqual([])
  })

  it('files still in iCloud (not downloaded) are reported and never treated as deleted', async () => {
    const remote = new MemoryRemote()
    const m = await mac(remote)
    m.write('todos/t1.json', { id: 't1', title: 'x' })
    await m.storage.syncNow()
    m.disk.remove(`${ROOT}/todos/t1.json`)
    m.write('todos/.t1.json.icloud', '')
    await m.storage.syncNow()
    expect(m.storage.lastImport).toMatchObject({ removed: 0, notDownloaded: ['todos/t1.json'] })
    expect(await m.storage.list('tasks')).toHaveLength(1)
  })
})

describe('phone → Mac: runs land in the lab book folder', () => {
  it('a run logged on the phone (offline first) is written into the folder with its entries', async () => {
    const remote = new MemoryRemote()
    const m = await mac(remote)
    m.write('protocols/v1.json', protocol)
    await m.storage.syncNow()

    const p = await phone(remote)
    await p.storage.syncNow()
    remote.online = false
    await p.storage.save('runs', { id: 'r1', protocol_version_id: 'v1', protocol_snapshot: protocol, status: 'running', started_at: '2026-11-29T09:00:00Z' })
    await p.storage.save('run_entries', { id: 'e2', run_id: 'r1', kind: 'deviation', body: { text: 'spun 6 min, not 5' }, recorded_at: '2026-11-29T09:06:00Z' })
    await p.storage.save('run_entries', { id: 'e1', run_id: 'r1', kind: 'step_done', step_id: 's1', recorded_at: '2026-11-29T09:01:00Z' })
    expect((await p.storage.syncNow()).offline).toBe(true)
    remote.online = true
    await p.storage.syncNow()

    await m.storage.syncNow()
    const book = m.json('lab-book/runs/r1.json')
    expect(book.run).toMatchObject({ id: 'r1', status: 'running', protocol_snapshot: { name: 'Sorbitol sync' } })
    expect(book.entries.map((e: { id: string }) => e.id)).toEqual(['e1', 'e2'])
  })

  it('a to-do ticked on the phone is written back to its file', async () => {
    const remote = new MemoryRemote()
    const m = await mac(remote)
    m.write('todos/t1.json', { id: 't1', title: 'Order FBS', done: false })
    await m.storage.syncNow()
    const p = await phone(remote)
    await p.storage.syncNow()
    await p.storage.save('tasks', { id: 't1', title: 'Order FBS', done: true })
    await p.storage.syncNow()
    await m.storage.syncNow()
    expect(m.json('todos/t1.json')).toEqual({ id: 't1', title: 'Order FBS', done: true })
  })

  it('if the file was also edited on the Mac, the folder wins and the phone version is kept beside it', async () => {
    const remote = new MemoryRemote()
    const m = await mac(remote)
    m.write('todos/t1.json', { id: 't1', title: 'Order FBS', done: false })
    await m.storage.syncNow()
    const p = await phone(remote)
    await p.storage.syncNow()
    await p.storage.save('tasks', { id: 't1', title: 'Order FBS', done: true })
    await p.storage.syncNow()

    m.write('todos/t1.json', { id: 't1', title: 'Order FBS (500 ml)', done: false }) // edited in the folder meanwhile
    await m.storage.sync.sync() // the phone's change arrives before the Mac re-reads the folder
    expect(m.json('todos/t1.json').title).toBe('Order FBS (500 ml)')
    expect(m.storage.lastConflicts).toHaveLength(1)
    const conflict = m.disk.files(`${ROOT}/todos`).find((f) => f.includes('.conflict-'))!
    expect(JSON.parse(m.disk.read(conflict)!)).toMatchObject({ done: true })

    await m.storage.syncNow() // folder version is published
    await p.storage.syncNow()
    expect((await p.storage.get('tasks', 't1'))!.data.title).toBe('Order FBS (500 ml)')
  })
})

describe('who may write what', () => {
  it('the phone cannot edit protocols', async () => {
    const p = await phone(new MemoryRemote())
    await expect(p.storage.save('protocol_versions', protocol)).rejects.toBeInstanceOf(ReadOnlyOnThisDeviceError)
  })

  it('on the Mac, an edit goes to the folder first', async () => {
    const m = await mac(new MemoryRemote())
    await m.storage.save('protocol_versions', protocol)
    expect(m.json('protocols/v1.json')).toMatchObject({ name: 'Sorbitol sync' })
  })

  it('on the Mac, authored data cannot be saved while the folder is unavailable', async () => {
    const m = await mac(new MemoryRemote())
    m.disk.remove(ROOT)
    await m.storage.syncNow() // notices on the next folder read
    await expect(m.storage.save('tasks', { id: 't2', title: 'x' })).rejects.toBeInstanceOf(FolderUnavailableError)
    expect(m.storage.folder.status.state).toBe('missing')
  })

  it('a save made while the folder is being read is not undone by that pass', async () => {
    const m = await mac(new MemoryRemote())
    m.write('protocols/v1.json', protocol)
    await m.storage.syncNow()

    // The folder read is slow, and Paul carries on working during it: here he
    // unlocks the protocol just after this pass has read the old file.
    const read = m.storage.folder.readText.bind(m.storage.folder)
    let once = true
    m.storage.folder.readText = async (path: string) => {
      const text = await read(path)
      if (once && path === 'protocols/v1.json') {
        once = false
        await m.storage.save('protocol_versions', { ...protocol, name: 'Sorbitol sync v2', locked: false })
      }
      return text
    }
    await m.storage.syncNow()
    m.storage.folder.readText = read

    expect((await m.storage.get('protocol_versions', 'v1'))!.data.name).toBe('Sorbitol sync v2')
    expect(m.json('protocols/v1.json')).toMatchObject({ name: 'Sorbitol sync v2' })
    // And the next pass, with nothing happening alongside it, agrees.
    await m.storage.syncNow()
    expect((await m.storage.get('protocol_versions', 'v1'))!.data.name).toBe('Sorbitol sync v2')
  })

  it('runs created on the Mac before a folder is connected are written once it is', async () => {
    const remote = new MemoryRemote()
    const disk = new FakeDisk()
    disk.mkdir(ROOT)
    const cache = await LocalCache.open(`mirror-mac-${n++}`)
    const folder = new FolderStore(memoryHandleStore(), { supported: true, picker: async () => new FakeDirHandle(disk, ROOT) })
    const storage = new Storage(cache, folder, remote)
    await storage.start()
    await storage.save('runs', { id: 'r9', protocol_snapshot: {}, status: 'running', started_at: '2026-11-29T09:00:00Z' })
    await folder.connect()
    await storage.onFolderConnected()
    expect(JSON.parse(disk.read(`${ROOT}/lab-book/runs/r9.json`)!).run.id).toBe('r9')
  })
})
