import { FolderStore, FolderUnavailableError } from '../../src/storage/folder/folderStore'
import { FakeDirHandle, FakeDisk, memoryHandleStore } from '../fakes/fakeFs'

// Connecting, remembering and reconnecting the Mac's master folder.

function setup() {
  const disk = new FakeDisk()
  disk.mkdir('iCloud/Lab')
  const handles = memoryHandleStore()
  let next: FakeDirHandle | Error = new FakeDirHandle(disk, 'iCloud/Lab')
  let ids = 0
  const make = () =>
    new FolderStore(handles, {
      supported: true,
      picker: async () => {
        if (next instanceof Error) throw next
        return next
      },
      newId: () => `folder-${++ids}`,
    })
  return {
    disk,
    handles,
    store: make(),
    /** A new app launch: same remembered handle, fresh in-memory state. */
    relaunch: make,
    pickNext(h: FakeDirHandle | Error) {
      next = h
    },
  }
}

describe('first connect', () => {
  it('marks an empty folder as the lab book and remembers it', async () => {
    const { store, disk, handles } = setup()
    expect((await store.restore()).state).toBe('not_connected')
    const s = await store.connect()
    expect(s).toEqual({ state: 'ready', name: 'Lab', folderId: 'folder-1' })
    expect(JSON.parse(disk.read('iCloud/Lab/.labcompanion/folder.json')!)).toMatchObject({ id: 'folder-1', app: 'lab-companion', format: 1 })
    expect(handles.saved?.folderId).toBe('folder-1')
  })

  it('adopts a folder that is already a lab book (e.g. a second Mac)', async () => {
    const { store, disk } = setup()
    disk.write('iCloud/Lab/.labcompanion/folder.json', JSON.stringify({ id: 'existing', app: 'lab-companion', format: 1 }))
    expect(await store.connect()).toMatchObject({ state: 'ready', folderId: 'existing' })
  })

  it('cancelling the picker changes nothing', async () => {
    const { store, pickNext } = setup()
    pickNext(Object.assign(new Error('cancelled'), { name: 'AbortError' }))
    expect((await store.connect()).state).toBe('not_connected')
  })

  it('refusing permission in the prompt changes nothing', async () => {
    const { store, disk, pickNext } = setup()
    const h = new FakeDirHandle(disk, 'iCloud/Lab')
    h.permission = 'prompt'
    h.grantOnRequest = 'denied'
    pickNext(h)
    expect((await store.connect()).state).toBe('not_connected')
  })

  it('is unavailable where the browser has no folder access (iPhone)', async () => {
    const store = new FolderStore(memoryHandleStore(), { supported: false, picker: async () => Promise.reject(new Error()) })
    expect((await store.restore()).state).toBe('unsupported')
  })
})

describe('next launch', () => {
  it('is ready straight away when permission is still granted', async () => {
    const { store, relaunch } = setup()
    await store.connect()
    expect(await relaunch().restore()).toEqual({ state: 'ready', name: 'Lab', folderId: 'folder-1' })
  })

  it('asks to re-grant when the browser dropped permission, without prompting by itself', async () => {
    const { store, relaunch, handles } = setup()
    await store.connect()
    const h = handles.saved!.handle as FakeDirHandle
    h.permission = 'prompt'
    const next = relaunch()
    expect(await next.restore()).toEqual({ state: 'needs_permission', name: 'Lab' })
    expect(h.requestCount).toBe(0)
    expect(await next.regrant()).toMatchObject({ state: 'ready' })
    expect(h.requestCount).toBe(1)
  })

  it('stays in needs_permission if the user says no', async () => {
    const { store, relaunch, handles } = setup()
    await store.connect()
    const h = handles.saved!.handle as FakeDirHandle
    h.permission = 'prompt'
    h.grantOnRequest = 'denied'
    expect((await relaunch().regrant()).state).toBe('needs_permission')
  })

  it('reports missing when the folder was moved, and reconnecting to it restores it', async () => {
    const { store, relaunch, disk, pickNext } = setup()
    await store.connect()
    disk.move('iCloud/Lab', 'iCloud/Archive/Lab')
    const next = relaunch()
    expect(await next.restore()).toEqual({ state: 'missing', name: 'Lab' })
    pickNext(new FakeDirHandle(disk, 'iCloud/Archive/Lab'))
    expect(await next.connect()).toMatchObject({ state: 'ready', folderId: 'folder-1' })
  })

  it('reports missing when the folder was deleted', async () => {
    const { store, relaunch, disk } = setup()
    await store.connect()
    disk.remove('iCloud/Lab')
    expect((await relaunch().restore()).state).toBe('missing')
  })

  it('reports missing when the folder is still there but its marker is gone', async () => {
    const { store, relaunch, disk } = setup()
    await store.connect()
    disk.remove('iCloud/Lab/.labcompanion')
    expect((await relaunch().restore()).state).toBe('missing')
  })
})

describe('picking the wrong folder on reconnect', () => {
  it('a different lab book needs confirmation; cancel keeps the old one', async () => {
    const { store, disk, pickNext, handles } = setup()
    await store.connect()
    disk.write('iCloud/Other/.labcompanion/folder.json', JSON.stringify({ id: 'other', app: 'lab-companion', format: 1 }))
    pickNext(new FakeDirHandle(disk, 'iCloud/Other'))
    expect(await store.connect()).toEqual({ state: 'mismatch', name: 'Other', expectedId: 'folder-1', foundId: 'other' })
    expect(handles.saved?.folderId).toBe('folder-1')
    expect(await store.cancelPicked()).toMatchObject({ state: 'ready', folderId: 'folder-1' })
  })

  it('an empty folder is not silently adopted, but can be on confirmation', async () => {
    const { store, disk, pickNext, handles } = setup()
    await store.connect()
    disk.mkdir('iCloud/Empty')
    pickNext(new FakeDirHandle(disk, 'iCloud/Empty'))
    expect(await store.connect()).toMatchObject({ state: 'mismatch', foundId: null })
    expect(disk.read('iCloud/Empty/.labcompanion/folder.json')).toBeUndefined()
    expect(await store.confirmPicked()).toMatchObject({ state: 'ready', name: 'Empty', folderId: 'folder-2' })
    expect(handles.saved?.folderId).toBe('folder-2')
  })
})

describe('reading and writing', () => {
  it('writes nested files and lists them', async () => {
    const { store, disk } = setup()
    await store.connect()
    await store.writeJson('protocols/p1.json', { id: 'p1' })
    await store.writeText('protocols/p2.json', '{"id":"p2"}')
    expect(JSON.parse(disk.read('iCloud/Lab/protocols/p1.json')!)).toEqual({ id: 'p1' })
    expect(await store.readJson('protocols/p1.json')).toEqual({ id: 'p1' })
    expect(await store.readText('protocols/none.json')).toBeNull()
    expect((await store.list('protocols')).files).toEqual(['p1.json', 'p2.json'])
    expect(await store.list('calendar')).toEqual({ files: [], notDownloaded: [] })
  })

  it('reports iCloud files that are not downloaded to this Mac', async () => {
    const { store, disk } = setup()
    await store.connect()
    disk.write('iCloud/Lab/protocols/.p3.json.icloud', '')
    disk.write('iCloud/Lab/protocols/p1.json', '{}')
    expect(await store.list('protocols')).toEqual({ files: ['p1.json'], notDownloaded: ['p3.json'] })
  })

  it('refuses paths that climb out of the folder', async () => {
    const { store } = setup()
    await store.connect()
    await expect(store.writeText('../escape.json', 'x')).rejects.toThrow(/Bad path/)
  })

  it('refuses to read or write when not connected', async () => {
    const { store } = setup()
    await expect(store.readText('a.json')).rejects.toBeInstanceOf(FolderUnavailableError)
  })

  it('notices when the folder disappears mid-session', async () => {
    const { store, disk } = setup()
    await store.connect()
    const seen: string[] = []
    store.subscribe((s) => seen.push(s.state))
    disk.remove('iCloud/Lab')
    await expect(store.writeText('lab-book/runs/r1.json', '{}')).rejects.toBeInstanceOf(FolderUnavailableError)
    expect(store.status.state).toBe('missing')
    expect(seen.at(-1)).toBe('missing')
  })

  it('notices when permission is revoked mid-session', async () => {
    const { store, handles } = setup()
    await store.connect()
    ;(handles.saved!.handle as FakeDirHandle).permission = 'prompt'
    await expect(store.readText('todos/a.json')).rejects.toBeInstanceOf(FolderUnavailableError)
    expect(store.status.state).toBe('needs_permission')
  })

  it('disconnect forgets the folder', async () => {
    const { store, relaunch } = setup()
    await store.connect()
    await store.disconnect()
    expect((await relaunch().restore()).state).toBe('not_connected')
  })
})
