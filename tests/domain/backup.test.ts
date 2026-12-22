import { LocalCache } from '../../src/storage/cache'
import { FolderStore } from '../../src/storage/folder/folderStore'
import { Storage } from '../../src/storage/storage'
import { MemoryRemote } from '../../src/storage/sync/memoryRemote'
import { FakeDirHandle, FakeDisk, memoryHandleStore } from '../fakes/fakeFs'
import { quietSync } from '../fakes/quietSync'
import { newProtocol, versionRow } from '../../src/domain/protocols'
import { newRecipe, recipeRow } from '../../src/domain/recipes'
import { AccountNotEmptyError, backupDue, backupName, makeBackup, pathOf, readBackup, restoreBackup } from '../../src/domain/backup'
import { archiveStateOf, countText, entriesOf, restoredRow } from '../../src/domain/archive'
import { crc32, fileText, makeZip, readZip, textFile } from '../../src/export/zip'

// Backup and security (V2.30.0): the zip itself, a round trip through it, and
// the restore refusing an account that is not empty. Plus the Archive's own
// reading of a row (V2.29.0), which decides what the one screen lists.

let n = 0
const ROOT = 'iCloud/Axolotl'

async function mac() {
  const disk = new FakeDisk()
  disk.mkdir(ROOT)
  const folder = new FolderStore(memoryHandleStore(), { supported: true, picker: async () => new FakeDirHandle(disk, ROOT), newId: () => 'lab' })
  const storage = new Storage(await LocalCache.open(`backup-${n++}`), folder, new MemoryRemote())
  await folder.connect()
  await quietSync(storage)
  return { storage, disk }
}

describe('the zip', () => {
  it('writes files a reader can read back, byte for byte', async () => {
    const bytes = new Uint8Array([0, 1, 2, 250, 255])
    const zip = makeZip([textFile('a/one.json', '{"id":"1"}\n'), { name: 'files/raw.bin', bytes }])
    const read = await readZip(await zip.arrayBuffer())
    expect(read.map((f) => f.name)).toEqual(['a/one.json', 'files/raw.bin'])
    expect(fileText(read[0])).toBe('{"id":"1"}\n')
    expect([...read[1].bytes]).toEqual([...bytes])
  })

  it('keeps names with characters a lab actually uses', async () => {
    const read = await readZip(await makeZip([textFile('recipes/µ-buffer.json', '{}')]).arrayBuffer())
    expect(read[0].name).toBe('recipes/µ-buffer.json')
  })

  it('checksums like a zip is meant to', () => {
    // The well-known CRC32 of "123456789".
    expect(crc32(new TextEncoder().encode('123456789'))).toBe(0xcbf43926)
  })

  it('refuses something that is not a zip', async () => {
    await expect(readZip(new TextEncoder().encode('not a zip at all').buffer as ArrayBuffer)).rejects.toThrow(/not a zip/)
  })
})

describe('a backup of the account', () => {
  it('holds every record in the folder’s own layout, with a manifest and the drill', async () => {
    const { storage } = await mac()
    const recipe = newRecipe('Complete medium')
    await storage.save('recipes', recipeRow(recipe))
    const protocol = newProtocol('Invasion', null)
    await storage.save('protocol_versions', versionRow(protocol))

    const made = await makeBackup(storage, { now: new Date('2026-12-22T10:00:00Z') })
    expect(made.name).toBe('axolotl-backup-20261222.zip')
    expect(made.manifest.counts.recipes).toBe(1)

    const files = await readZip(await made.blob.arrayBuffer())
    const names = files.map((f) => f.name)
    expect(names).toContain('manifest.json')
    expect(names).toContain('README.md')
    expect(names).toContain(pathOf('recipes', recipe.id))
    expect(names).toContain(pathOf('protocol_versions', protocol.id))
    // The lab book is readable as well as restorable.
    expect(names).toContain(`protocols/${protocol.id}.md`)
    expect(fileText(files.find((f) => f.name === 'README.md')!)).toMatch(/Restoring, step by step/)
  })

  it('names the backup after the day it was made', () => {
    expect(backupName(new Date('2027-01-05T23:00:00'))).toBe('axolotl-backup-20270105.zip')
  })
})

describe('restoring', () => {
  it('puts a backup into an empty account', async () => {
    const first = await mac()
    const recipe = newRecipe('Complete medium', { shelf_life_days: 7 })
    await first.storage.save('recipes', recipeRow(recipe))
    const made = await makeBackup(first.storage)

    const second = await mac()
    const contents = await readBackup(await made.blob.arrayBuffer())
    expect(contents.manifest?.app).toBe('axolotl')
    expect(contents.skipped).toEqual([])
    const report = await restoreBackup(second.storage, contents)
    expect(report.problems).toEqual([])
    expect(report.written).toBeGreaterThan(0)
    const back = await second.storage.cache.get('recipes', recipe.id)
    expect(back?.data.name).toBe('Complete medium')
    expect(back?.data.shelf_life_days).toBe(7)
  })

  it('refuses an account that already holds records, and changes nothing', async () => {
    const { storage } = await mac()
    const mine = newRecipe('Mine')
    await storage.save('recipes', recipeRow(mine))
    const made = await makeBackup(storage)

    const other = await mac()
    await other.storage.save('recipes', recipeRow(newRecipe('Theirs')))
    const contents = await readBackup(await made.blob.arrayBuffer())
    await expect(restoreBackup(other.storage, contents)).rejects.toThrow(AccountNotEmptyError)
    expect(await other.storage.cache.get('recipes', mine.id)).toBeUndefined()

    // Told to go on anyway, it adds what is missing and leaves the rest alone.
    const report = await restoreBackup(other.storage, contents, { force: true })
    expect(report.written).toBeGreaterThan(0)
    expect((await other.storage.cache.list('recipes')).map((r) => r.data.name).sort()).toEqual(['Mine', 'Theirs'])
  })

  it('refuses a zip that was not made by Axolotl', async () => {
    const { storage } = await mac()
    const zip = makeZip([textFile('manifest.json', JSON.stringify({ app: 'something-else' }))])
    const contents = await readBackup(await zip.arrayBuffer())
    await expect(restoreBackup(storage, contents)).rejects.toThrow(/not made by Axolotl/)
  })
})

describe('asking for a backup', () => {
  const now = new Date('2026-12-22T10:00:00Z')
  it('asks when there has never been one, and monthly after that', () => {
    expect(backupDue(null, 0, now).due).toBe(true)
    expect(backupDue('2026-12-20T10:00:00Z', 0, now).due).toBe(false)
    expect(backupDue('2026-11-10T10:00:00Z', 0, now)).toMatchObject({ due: true, days: 42 })
  })

  it('asks sooner after a heavy spell', () => {
    expect(backupDue('2026-12-08T10:00:00Z', 400, now).due).toBe(true)
    expect(backupDue('2026-12-08T10:00:00Z', 3, now).due).toBe(false)
  })
})

describe('what the Archive lists', () => {
  it('tells an archived record from a deleted one, and puts either back', () => {
    const archived = { id: 'a', name: 'pOld', archived_at: '2026-12-01T00:00:00Z', deleted_at: null }
    const deleted = { id: 'b', name: 'pGone', archived_at: null, deleted_at: '2026-12-10T00:00:00Z' }
    expect(archiveStateOf(archived)).toBe('archived')
    expect(archiveStateOf(deleted)).toBe('retired')
    expect(archiveStateOf({ id: 'c', name: 'pHere' })).toBeNull()

    const entries = entriesOf('plasmids', [archived, deleted, { id: 'c', name: 'pHere' }], (row) => ({ title: String(row.name), detail: '' }))
    expect(entries.map((e) => e.title)).toEqual(['pGone', 'pOld'])
    expect(countText(entries)).toBe('1 archived, 1 deleted')
    expect(restoredRow(archived)).toMatchObject({ archived_at: null, deleted_at: null })
    expect(restoredRow(deleted)).toMatchObject({ deleted_at: null })
  })
})
