import { runDoc, protocolDoc } from '../export/document'
import { toMarkdown } from '../export/render'
import { makeZip, readZip, textFile, fileText, type ZipFile } from '../export/zip'
import type { LocalRecord } from '../storage/cache'
import { FOLDER_DIRS } from '../storage/folderMirror'
import { KINDS, type Kind, type Row } from '../storage/kinds'
import type { Storage } from '../storage/storage'
import { toEntry, toRun, type Entry } from './runs'
import { toVersion } from './protocols'

// Backup and restore (V2.30.0).
//
// The lab book folder on the computer is the master copy and Supabase is the
// working copy, which covers a lost phone and a lost laptop — but not a
// deleted account, a mistaken bulk delete, or the day you need the whole
// thing as one file for the institute. So: a zip of everything, laid out
// exactly like the folder, with the records as JSON and the lab book also as
// readable Markdown, and a restore that puts it back into an empty account.
//
// The zip is deliberately plain. A person with the zip and no Axolotl still
// has their protocols and their lab book in files they can read.

export const BACKUP_FORMAT = 1
export const LAST_BACKUP_KEY = 'backup:last'
/** How long a backup is good for before the app asks for another. */
export const BACKUP_EVERY_DAYS = 30

export interface BackupManifest {
  app: 'axolotl'
  format: number
  madeAt: string
  /** How many records of each kind the zip holds. */
  counts: Record<string, number>
  /** Files from the folder that went in. */
  files: number
  version?: string
}

const pad = (n: number) => String(n).padStart(2, '0')
export const backupName = (now = new Date()) => `axolotl-backup-${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}.zip`

const DRILL = `# Axolotl backup

This zip is a whole Axolotl account: every record as JSON, the lab book also as
Markdown you can read without any software, and the files from the lab book
folder. It is laid out exactly like the folder on your computer, so a restore is
a copy.

## What is in here

| Folder | What it holds |
| --- | --- |
| projects, experiments | your projects and experiments |
| protocols | every version of every protocol |
| lab-book/runs | the runs, as JSON and as Markdown |
| recipes, reagents | the recipe book and the reagent shelf |
| cultures | culture lines and their logs |
| plasmids, storage, mice, instruments | the repositories |
| calendar, todos, notes | planning and writing |
| attachments/files | the images and documents, when the folder was connected |
| papers | the paper library, its folders and annotations |
| papers/files | the PDFs, when the folder was connected |

## Restoring, step by step

1. Sign in to Axolotl on the computer with the account you want to restore into.
   Restoring is meant for an **empty account**: if it already holds records, the
   restore refuses rather than mixing two labs together.
2. Connect your lab book folder (Settings → Storage). The folder is the master
   copy, so restoring writes there first and the cloud follows.
3. Settings → Backup → **Restore from a backup**, and choose this zip.
4. Wait for the sync line to go quiet. Everything is now on this computer, in
   the folder and on the server.
5. On the phone, sign in and let it sync. The phone is a view of the server, so
   it needs nothing else.

## Checking a backup without restoring

Open any file in \`protocols\` in a text editor: it is readable JSON. Open a file
in \`lab-book/runs\` ending in \`.md\`: that is the run as a person reads it. If
those two are there and readable, the backup is good.

## If you have lost the device

1. Sign out everywhere you can still reach (Settings → Security on another
   device) and change the account password.
2. Set up two-factor again on the new device; your recovery codes let you in if
   the authenticator went with the device.
3. Restore this zip into the account on the new computer, as above.
4. Check the lab book folder is connected before you start work, or the new
   device has nothing to be master of.
`

/** The path a record takes in the zip: the same place the folder keeps it. */
export const pathOf = (kind: Kind, id: string) => `${FOLDER_DIRS[kind]}/${id}.json`

const sortedJson = (row: Row) => JSON.stringify(row, Object.keys(row).sort(), 2) + '\n'

export interface BackupResult {
  blob: Blob
  manifest: BackupManifest
  name: string
}

/**
 * Everything in the account as one zip. Records come from the local cache,
 * which is the whole account on the computer; attachment files come from the
 * folder when it is connected, and the zip says how many went in, so a backup
 * made on the phone never pretends to hold the images.
 */
export async function makeBackup(storage: Storage, opts: { now?: Date; version?: string; paperPdfs?: boolean } = {}): Promise<BackupResult> {
  const now = opts.now ?? new Date()
  const files: ZipFile[] = []
  const counts: Record<string, number> = {}

  const recordsByKind = new Map<Kind, LocalRecord[]>()
  for (const kind of KINDS) {
    // Retired rows go in too: a backup of only the living records would quietly
    // resurrect everything you deleted when it was restored.
    const records = await storage.cache.list(kind, { includeDeleted: true })
    recordsByKind.set(kind, records)
    if (records.length) counts[kind] = records.length
    for (const r of records) files.push(textFile(pathOf(kind, r.id), sortedJson(r.data)))
  }

  // The lab book, readable. One Markdown file per run, and one per protocol
  // version, so the zip is useful to a person and not only to the app.
  const entries = (recordsByKind.get('run_entries') ?? []).map((r) => toEntry(r.data as unknown as Record<string, unknown>))
  for (const r of recordsByKind.get('runs') ?? []) {
    const run = toRun(r.data as unknown as Record<string, unknown>)
    const mine = entries.filter((e: Entry) => e.run_id === run.id)
    try {
      files.push(textFile(`lab-book/runs/${run.id}.md`, toMarkdown(runDoc(run, mine))))
    } catch {
      // A run whose snapshot cannot be read is still in the zip as JSON; the
      // readable copy is a convenience, never the record.
    }
  }
  for (const r of recordsByKind.get('protocol_versions') ?? []) {
    try {
      const v = toVersion(r.data as unknown as Record<string, unknown>)
      files.push(textFile(`protocols/${v.id}.md`, toMarkdown(protocolDoc(v))))
    } catch {
      // as above
    }
  }

  // The files themselves, when this device has the folder.
  let fileCount = 0
  if (storage.folder.ready) {
    for (const dir of ['attachments/files', 'plasmids/files', ...(opts.paperPdfs === false ? [] : ['papers/files'])]) {
      const listed = await storage.folder.list(dir).catch(() => ({ files: [] as string[], notDownloaded: [] as string[] }))
      for (const name of listed.files) {
        const blob = await storage.folder.readBinary(`${dir}/${name}`).catch(() => null)
        if (!blob) continue
        files.push({ name: `${dir}/${name}`, bytes: new Uint8Array(await blob.arrayBuffer()) })
        fileCount++
      }
    }
  }

  const manifest: BackupManifest = { app: 'axolotl', format: BACKUP_FORMAT, madeAt: now.toISOString(), counts, files: fileCount, version: opts.version }
  files.unshift(textFile('README.md', DRILL), textFile('manifest.json', JSON.stringify(manifest, null, 2) + '\n'))

  return { blob: makeZip(files, now), manifest, name: backupName(now) }
}

/** The written drill, so Settings can show it as well as the zip carrying it. */
export const restoreDrill = () => DRILL

// ------------------------------------------------------------------ restore

export interface BackupContents {
  manifest: BackupManifest | null
  /** The records in it, by kind. */
  records: { kind: Kind; row: Row }[]
  /** Files that are not records: the images and documents. */
  files: ZipFile[]
  /** Entries the restore could not place, named so they can be looked at. */
  skipped: string[]
}

const KIND_BY_DIR = new Map<string, Kind>()
for (const kind of KINDS) {
  // runs and run_entries share a directory; a record says which it is by its shape.
  if (!KIND_BY_DIR.has(FOLDER_DIRS[kind])) KIND_BY_DIR.set(FOLDER_DIRS[kind], kind)
}

/** Which kind a path in the zip belongs to. */
export function kindOfPath(path: string, row: Row): Kind | null {
  const dir = path.slice(0, path.lastIndexOf('/'))
  if (dir === FOLDER_DIRS.runs) return 'run_id' in row ? 'run_entries' : 'runs'
  const direct = KINDS.find((k) => FOLDER_DIRS[k] === dir)
  return direct ?? null
}

/** Reads a backup zip without writing anything, so it can be checked first. */
export async function readBackup(data: ArrayBuffer): Promise<BackupContents> {
  const zip = await readZip(data)
  let manifest: BackupManifest | null = null
  const records: { kind: Kind; row: Row }[] = []
  const files: ZipFile[] = []
  const skipped: string[] = []

  for (const f of zip) {
    if (f.name === 'manifest.json') {
      try {
        manifest = JSON.parse(fileText(f)) as BackupManifest
      } catch {
        skipped.push(f.name)
      }
      continue
    }
    if (f.name === 'README.md' || f.name.endsWith('.md')) continue
    if (!f.name.endsWith('.json')) {
      files.push(f)
      continue
    }
    let row: Row
    try {
      row = JSON.parse(fileText(f)) as Row
    } catch {
      skipped.push(f.name)
      continue
    }
    const kind = row && typeof row === 'object' && typeof row.id === 'string' ? kindOfPath(f.name, row) : null
    if (!kind) {
      skipped.push(f.name)
      continue
    }
    records.push({ kind, row })
  }
  return { manifest, records, files, skipped }
}

/** Kinds written before the kinds that point at them, so a parent is never missing. */
const RESTORE_ORDER: Kind[] = [
  'user_settings',
  'projects',
  'protocol_versions',
  'experiments',
  'runs',
  'run_entries',
  'recipes',
  'reagents',
  'reagent_lots',
  'plasmids',
  'primers',
  'instruments',
  'culture_lines',
  'culture_log',
  'storage_units',
  'sample_boxes',
  'samples',
  'sample_events',
  'mouse_cages',
  'mice',
  'mouse_events',
  'mouse_readings',
  'mouse_discards',
  'calendar_events',
  'tasks',
  'notes',
  'attachments',
  'paper_settings',
  'paper_folders',
  'papers',
  'paper_marks',
]

export interface RestoreReport {
  written: number
  /** Records the account already held, left alone. */
  skipped: number
  problems: string[]
}

export class AccountNotEmptyError extends Error {
  constructor(public counts: Record<string, number>) {
    const what = Object.entries(counts)
      .map(([k, n]) => `${n} ${k.replace(/_/g, ' ')}`)
      .join(', ')
    super(`This account already holds ${what}. A restore is for an empty account, so nothing was changed. Purge the account first, or restore into a new one.`)
    this.name = 'AccountNotEmptyError'
  }
}

/** What the account holds now, for the empty check. Settings do not count. */
export async function accountCounts(storage: Storage): Promise<Record<string, number>> {
  const counts: Record<string, number> = {}
  for (const kind of KINDS) {
    if (kind === 'user_settings' || kind === 'paper_settings') continue
    const n = (await storage.cache.list(kind, { includeDeleted: true })).length
    if (n) counts[kind] = n
  }
  return counts
}

/**
 * Writes a backup into this account. Refuses an account that already holds
 * records unless told to go on anyway, and writes in dependency order so a
 * run never lands before the protocol it ran.
 */
export async function restoreBackup(storage: Storage, contents: BackupContents, opts: { force?: boolean } = {}): Promise<RestoreReport> {
  if (contents.manifest && contents.manifest.app !== 'axolotl') throw new Error('That zip was not made by Axolotl.')
  if (!opts.force) {
    const counts = await accountCounts(storage)
    if (Object.keys(counts).length) throw new AccountNotEmptyError(counts)
  }
  const report: RestoreReport = { written: 0, skipped: 0, problems: [] }
  const order = [...RESTORE_ORDER, ...KINDS.filter((k) => !RESTORE_ORDER.includes(k))]
  for (const kind of order) {
    for (const { row } of contents.records.filter((r) => r.kind === kind)) {
      try {
        const existing = await storage.cache.get(kind, String(row.id))
        if (existing) {
          report.skipped++
          continue
        }
        await storage.save(kind, row)
        report.written++
      } catch (e) {
        report.problems.push(`${kind} ${String(row.id)}: ${e instanceof Error ? e.message : String(e)}`)
      }
    }
  }
  // The files, back into the folder they came from.
  if (storage.folder.ready) {
    for (const f of contents.files) {
      try {
        await storage.folder.writeBinary(f.name, new Blob([f.bytes as unknown as BlobPart]))
      } catch (e) {
        report.problems.push(`${f.name}: ${e instanceof Error ? e.message : String(e)}`)
      }
    }
  } else if (contents.files.length) {
    report.problems.push(`${contents.files.length} files were not restored: connect the lab book folder first, then restore again to put them back.`)
  }
  return report
}

// ------------------------------------------------------------------ the prompt

export interface BackupDue {
  due: boolean
  /** Days since the last backup, null when there has never been one. */
  days: number | null
  /** Why it is being asked for now. */
  why: string
}

/**
 * Whether to ask for a backup: monthly, or sooner after a heavy week — a
 * fortnight of work with no backup is worth more than a quiet month.
 */
export function backupDue(lastAt: string | null, changesThisWeek: number, now = new Date(), everyDays = BACKUP_EVERY_DAYS): BackupDue {
  if (!lastAt) return { due: true, days: null, why: 'There is no backup of this account yet.' }
  const days = Math.floor((now.getTime() - Date.parse(lastAt)) / 86_400_000)
  if (Number.isNaN(days)) return { due: true, days: null, why: 'There is no backup of this account yet.' }
  if (days >= everyDays) return { due: true, days, why: `The last backup was ${days} days ago.` }
  if (days >= 7 && changesThisWeek >= 200) return { due: true, days, why: `A busy fortnight: ${changesThisWeek} records changed since the last backup ${days} days ago.` }
  return { due: false, days, why: `Last backup ${days === 0 ? 'today' : `${days} days ago`}.` }
}

/**
 * Which reminder this is, so clearing one is not clearing them all (V2.30.1):
 * a new backup starts over, and an ignored one asks again an interval later.
 */
export function backupReminder(lastAt: string | null, now = new Date(), everyDays = BACKUP_EVERY_DAYS): string {
  const from = lastAt ? Date.parse(lastAt) : 0
  const start = Number.isNaN(from) ? 0 : from
  return `backup:${lastAt ?? 'never'}:${Math.floor((now.getTime() - start) / 86_400_000 / Math.max(1, everyDays))}`
}
