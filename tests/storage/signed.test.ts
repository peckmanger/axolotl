import { addCorrection, sign, SignedRecordError } from '../../src/domain/signing'
import { LocalCache } from '../../src/storage/cache'
import { FolderStore } from '../../src/storage/folder/folderStore'
import { Storage } from '../../src/storage/storage'
import { MemoryRemote } from '../../src/storage/sync/memoryRemote'
import { FakeDirHandle, FakeDisk, memoryHandleStore } from '../fakes/fakeFs'

// A signed experiment cannot be changed quietly, from the app or from the folder.

const ROOT = 'iCloud/Lab'
let n = 0

async function mac() {
  const disk = new FakeDisk()
  disk.mkdir(ROOT)
  const folder = new FolderStore(memoryHandleStore(), {
    supported: true,
    picker: async () => new FakeDirHandle(disk, ROOT),
    newId: () => 'lab',
  })
  const storage = new Storage(await LocalCache.open(`signed-${n++}`), folder, new MemoryRemote())
  await folder.connect()
  await storage.onFolderConnected()
  return { storage, disk }
}

const x = {
  id: 'x1',
  project_id: 'p1',
  code: '0001-0000-0001',
  name: 'Sync',
  status: 'done',
  planned_date: null,
  results: 'Worked.',
  settings: {},
}

describe('a signed experiment', () => {
  it('refuses edits in the app; takes a correction', async () => {
    const { storage } = await mac()
    const s = sign({ ...x, signed_at: null, signed_by: null, corrections: [] }, 'a@x.org')
    await storage.save('experiments', s)
    await expect(storage.save('experiments', { ...s, results: 'Changed' })).rejects.toThrow(SignedRecordError)
    await storage.save(
      'experiments',
      addCorrection(s, {
        author: 'a@x.org',
        reason: 'Typo',
        text: 'Worked well.',
      }),
    )
    expect((await storage.get('experiments', 'x1'))?.data.results).toBe('Worked.')
    await expect(storage.purge('experiments', ['x1'])).rejects.toThrow(SignedRecordError)
  })

  it('an edit made to its file in the folder is put back, and kept beside it', async () => {
    const { storage, disk } = await mac()
    const s = sign({ ...x, signed_at: null, signed_by: null, corrections: [] }, 'a@x.org')
    await storage.save('experiments', s)
    await storage.syncNow()
    disk.write(`${ROOT}/experiments/x1.json`, JSON.stringify({ ...s, results: 'Edited in Finder' }))
    await storage.syncNow()
    expect((await storage.get('experiments', 'x1'))?.data.results).toBe('Worked.')
    expect(JSON.parse(disk.read(`${ROOT}/experiments/x1.json`)!).results).toBe('Worked.')
    expect(storage.lastImport?.problems.join(' ')).toMatch(/signed/)
  })
})
