import { LocalCache } from '../../src/storage/cache'
import { FolderStore, isSafeName, LOCK_RETRY_DELAYS, withLockRetry } from '../../src/storage/folder/folderStore'
import { syncCopyOf } from '../../src/storage/folderMirror'
import { Storage } from '../../src/storage/storage'
import { MemoryRemote } from '../../src/storage/sync/memoryRemote'
import { FakeDirHandle, FakeDisk, memoryHandleStore } from '../fakes/fakeFs'

// The lab book folder has to behave on Windows too: OneDrive leaves conflict
// copies and locks a file it is uploading, and Windows refuses names that a
// Mac accepts. A folder written on one computer must open on the other.

let n = 0
const ROOT = 'OneDrive/Axolotl'

async function pc(disk = new FakeDisk()) {
  disk.mkdir(ROOT)
  const cache = await LocalCache.open(`win-${n++}`)
  const folder = new FolderStore(memoryHandleStore(), { supported: true, picker: async () => new FakeDirHandle(disk, ROOT), newId: () => 'lab-1' })
  const storage = new Storage(cache, folder, new MemoryRemote())
  await folder.connect()
  await storage.onFolderConnected()
  return { storage, disk, write: (p: string, v: unknown) => disk.write(`${ROOT}/${p}`, typeof v === 'string' ? v : JSON.stringify(v)) }
}

describe('names that work on both computers', () => {
  it.each(['CON', 'con.json', 'NUL.json', 'LPT1.json', 'aux.json', 'name.', 'COM3.json'])('refuses %s, which Windows cannot hold', (name) => {
    expect(isSafeName(name)).toBe(false)
  })

  it('accepts the names Axolotl actually writes', () => {
    expect(isSafeName('4f3a9c72-2b1e-4e63-9c7d-6f0a1b2c3d4e.json')).toBe(true)
    expect(isSafeName('0001-0000-0002-20261130-003-blot-raw.png')).toBe(true)
    expect(isSafeName('conference-notes.json')).toBe(true) // only the exact device names are refused
  })

  it('refuses a reserved name as a path, wherever it appears', async () => {
    const { storage } = await pc()
    await expect(storage.folder.writeText('notes/con.json', '{}')).rejects.toThrow(/not an allowed name/)
    await expect(storage.folder.readText('notes/nul.json')).rejects.toThrow(/not an allowed name/)
  })
})

describe('OneDrive gets in the way', () => {
  it('leaves a conflict copy alone instead of importing it as a second record', async () => {
    const p = await pc()
    const id = '4f3a9c72-2b1e-4e63-9c7d-6f0a1b2c3d4e'
    p.write(`todos/${id}.json`, { id, title: 'Order FBS' })
    p.write(`todos/${id}-DESKTOP-1AB2C3D.json`, { id, title: 'Order FBS (the other PC)' })
    p.write(`todos/${id} 2.json`, { id, title: 'The iCloud kind of copy' })
    await p.storage.syncNow()

    const tasks = await p.storage.list('tasks')
    expect(tasks.map((t) => t.data.title)).toEqual(['Order FBS'])
    expect(p.storage.lastImport!.syncCopies).toEqual([`todos/${id} 2.json`, `todos/${id}-DESKTOP-1AB2C3D.json`])
    expect(p.storage.lastImport!.problems).toEqual([])
  })

  it('knows a sync copy from a conflict file Axolotl wrote itself', () => {
    const id = '4f3a9c72-2b1e-4e63-9c7d-6f0a1b2c3d4e'
    expect(syncCopyOf(`${id} 2.json`)).toBe(id)
    expect(syncCopyOf(`${id} (conflicted copy).json`)).toBe(id)
    expect(syncCopyOf(`${id}.json`)).toBeNull()
    expect(syncCopyOf(`${id}.conflict-2026-11-30T10-00-00-000Z.json`)).toBeNull()
    expect(syncCopyOf('notes.json')).toBeNull()
  })

  it('reports a file it cannot read as not downloaded, and keeps the record', async () => {
    const p = await pc()
    const id = '4f3a9c72-2b1e-4e63-9c7d-6f0a1b2c3d4e'
    p.write(`todos/${id}.json`, { id, title: 'Order FBS' })
    await p.storage.syncNow()
    expect(await p.storage.list('tasks')).toHaveLength(1)

    // OneDrive "online-only": the file is listed but reading it fails offline.
    p.disk.failRead(`${ROOT}/todos/${id}.json`, Object.assign(new Error('offline'), { name: 'NotReadableError' }))
    await p.storage.syncNow()
    expect(p.storage.lastImport!.notDownloaded).toEqual([`todos/${id}.json`])
    expect(p.storage.lastImport!.removed).toBe(0)
    expect(await p.storage.list('tasks')).toHaveLength(1)
  })

  it('tries again when a write is refused because the file is locked for a moment', async () => {
    let attempts = 0
    const waited: number[] = []
    const result = await withLockRetry(
      async () => {
        attempts++
        if (attempts < 3) throw Object.assign(new Error('locked'), { name: 'NoModificationAllowedError' })
        return 'written'
      },
      LOCK_RETRY_DELAYS,
      async (ms) => void waited.push(ms),
    )
    expect(result).toBe('written')
    expect(attempts).toBe(3)
    expect(waited).toEqual([150, 500])
  })

  it('gives up on a lock that never clears, and never retries a different error', async () => {
    const locked = async () => {
      throw Object.assign(new Error('locked'), { name: 'NoModificationAllowedError' })
    }
    await expect(withLockRetry(locked, [1, 1], async () => undefined)).rejects.toThrow(/locked/)
    let tries = 0
    await expect(
      withLockRetry(
        async () => {
          tries++
          throw new Error('disk full')
        },
        [1, 1],
        async () => undefined,
      ),
    ).rejects.toThrow(/disk full/)
    expect(tries).toBe(1)
  })
})
