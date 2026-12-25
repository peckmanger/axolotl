import type { LocalCache, LocalRecord } from './cache'
import { BadPathError, FolderUnavailableError, isSafeName, type FolderStore } from './folder/folderStore'
import { RULES, stripServerColumns, type Kind, type Row } from './kinds'
import { sha256, stableStringify } from './stable'

// Keeps the Mac folder and the local cache in step. The folder is the master:
//
//   import  folder → cache → outbox → Supabase    (files you edited are published)
//   export  Supabase → cache → folder             (runs and to-dos from the phone land in the folder)
//
// For each file the hash of the content last mirrored is remembered. When a
// file changed in the folder AND the server sent a different version, the
// folder wins, and the server's version is saved next to it as
// "<id>.conflict-<time>.json" so nothing is lost.
//
// Two safety rules on top, because the folder must survive bad data from the
// server and accidents on the Mac:
//
//   * A file name is only ever built from an id that is plain letters,
//     digits, dash or underscore (a UUID in practice). Anything else, from
//     the server or from a file, is refused, so a record can never name a
//     path of its own choosing.
//   * More than BULK_DELETE_LIMIT deletions in one go are held, not done,
//     until you confirm them. That covers the server asking to remove many
//     files at once, and many files vanishing from the folder at once.

export const FOLDER_DIRS: Record<Kind, string> = {
  projects: 'projects',
  experiments: 'experiments',
  protocol_versions: 'protocols',
  calendar_events: 'calendar',
  tasks: 'todos',
  notes: 'notes',
  attachments: 'attachments',
  culture_lines: 'cultures',
  culture_log: 'cultures/log',
  reagents: 'reagents',
  reagent_lots: 'reagents/lots',
  recipes: 'recipes',
  storage_units: 'storage/freezers',
  sample_boxes: 'storage/boxes',
  samples: 'storage/samples',
  sample_events: 'storage/history',
  mouse_cages: 'mice/cages',
  mice: 'mice/mice',
  mouse_events: 'mice/history',
  mouse_readings: 'mice/readings',
  mouse_discards: 'mice/discards',
  instruments: 'instruments',
  plasmids: 'plasmids',
  primers: 'plasmids/primers',
  user_settings: 'settings',
  runs: 'lab-book/runs',
  run_entries: 'lab-book/runs',
  papers: 'papers',
  paper_folders: 'papers/folders',
  // One file per paper, holding every annotation on it, named as the paper is.
  paper_marks: 'papers/marks',
  paper_settings: 'papers/settings',
}

export const BULK_DELETE_LIMIT = 5
const SAFE_ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/
export const isSafeId = (id: unknown): id is string => typeof id === 'string' && SAFE_ID.test(id)

/** Deletions waiting for a yes: either the server asked for them, or the files vanished from the folder. */
export interface HeldDeletes {
  source: 'server' | 'folder'
  items: { kind: Kind; id: string }[]
}

const UUID_PREFIX = /^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})(.+)$/i

/** The record id a cloud drive's conflict copy belongs to, or null if the name is not such a copy. */
export function syncCopyOf(fileName: string): string | null {
  const stem = fileName.replace(/\.json$/i, '')
  const m = UUID_PREFIX.exec(stem)
  return m && !m[2].startsWith('.conflict-') ? m[1] : null
}

/** Reading a file failed because it is only in the cloud (OneDrive "online-only", offline), not because the folder is gone. */
function couldNotRead(e: unknown) {
  return !(e instanceof FolderUnavailableError) && !(e instanceof BadPathError)
}

const FOLDER_AUTHORED = (Object.keys(RULES) as Kind[]).filter((k) => RULES[k].folderAuthored)

export interface ImportReport {
  imported: number
  removed: number
  conflicts: string[]
  problems: string[]
  notDownloaded: string[]
  /**
   * Copies a cloud drive made when two devices changed the same file at once
   * ("<id> 2.json" from iCloud, "<id>-DESKTOP-1AB2C3D.json" from OneDrive,
   * "<id> (conflicted copy).json" from Dropbox). Never imported; listed so
   * you can merge and delete them.
   */
  syncCopies: string[]
  /** Files that vanished from the folder but were held back, because there were too many at once. */
  held: number
}

const fileText = (row: Row) => JSON.stringify(sortedObject(row), null, 2) + '\n'

function sameData(text: string, data: Row): boolean {
  try {
    return stableStringify(stripServerColumns(JSON.parse(text) as Row)) === stableStringify(data)
  } catch {
    return false
  }
}

function sortedObject(row: Row): Row {
  return JSON.parse(stableStringify(row)) as Row
}

export class FolderMirror {
  held: HeldDeletes | null = null

  constructor(
    private folder: FolderStore,
    private cache: LocalCache,
    private opts: {
      now?: () => Date
      onHeld?: (h: HeldDeletes | null) => void
      /** Is this exact file a record the cloud gave up (offloaded)? Then it is read in without being sent again. */
      isOffloaded?: (kind: Kind, id: string, hash: string) => Promise<boolean>
      /** May the folder's version replace the cached one? A refusal keeps the cache's version and says why. */
      guard?: (kind: Kind, current: Row | null, next: Row) => string | null
    } = {},
  ) {}

  pathFor(kind: Kind, id: string) {
    if (!isSafeId(id)) throw new BadPathError(String(id), 'a record id may only hold letters, digits, - and _')
    return `${FOLDER_DIRS[kind]}/${id}.json`
  }

  private setHeld(h: HeldDeletes | null) {
    this.held = h
    this.opts.onHeld?.(h)
  }

  private async mirrored(path: string) {
    return this.cache.getMeta<string>(`mirror:${path}`)
  }

  private async setMirrored(path: string, hash: string | null) {
    if (hash === null) await this.cache.deleteMeta(`mirror:${path}`)
    else await this.cache.setMeta(`mirror:${path}`, hash)
  }

  /** Reads every authored file; anything new or changed is saved to the cache and queued for sync. */
  async importFromFolder(): Promise<ImportReport> {
    const report: ImportReport = { imported: 0, removed: 0, conflicts: [], problems: [], notDownloaded: [], syncCopies: [], held: 0 }
    const gone: { kind: Kind; id: string }[] = []
    for (const kind of FOLDER_AUTHORED) {
      const dir = FOLDER_DIRS[kind]
      const { files, notDownloaded } = await this.folder.list(dir)
      report.notDownloaded.push(...notDownloaded.map((n) => `${dir}/${n}`))
      const seen = new Set<string>()

      for (const name of files) {
        if (!name.endsWith('.json') || name.includes('.conflict-')) continue
        const path = `${dir}/${name}`
        // What this file looked like the last time the two sides agreed, read
        // before the file itself: see the guard below.
        const was = await this.mirrored(path)
        const copyOf = syncCopyOf(name)
        if (copyOf) {
          report.syncCopies.push(path)
          continue
        }
        if (!isSafeName(name)) {
          report.problems.push(`${path}: Axolotl only reads files named <id>.json`)
          continue
        }
        let text: string
        try {
          text = (await this.folder.readText(path)) ?? ''
        } catch (e) {
          if (!couldNotRead(e)) throw e
          // OneDrive "online-only" files are fetched when read; offline that
          // fails. Treat it like an iCloud placeholder: not here yet, not gone.
          report.notDownloaded.push(path)
          seen.add(name.replace(/\.json$/, ''))
          continue
        }
        const hash = await sha256(text)
        let row: Row
        try {
          row = JSON.parse(text) as Row
        } catch {
          report.problems.push(`${path}: not valid JSON`)
          continue
        }
        if (typeof row?.id !== 'string' || `${row.id}.json` !== name) {
          report.problems.push(`${path}: "id" must match the file name`)
          continue
        }
        if (!isSafeId(row.id)) {
          report.problems.push(`${path}: the id may only hold letters, digits, - and _`)
          continue
        }
        seen.add(row.id)
        if (hash === was) continue

        // Reading the folder takes a while, and the app goes on saving while
        // it happens. A save writes the file and records its hash, so a hash
        // that has moved since this pass started means the text in hand is
        // already out of date: leave that record alone rather than undoing
        // the save. The file on disk is the saved version, so the two sides
        // agree and the next pass has nothing to do.
        if ((await this.mirrored(path)) !== was) continue

        const current = await this.cache.get(kind, row.id)
        const data = stripServerColumns(row)
        if (!current || stableStringify(current.data) !== stableStringify(data)) {
          const refused = this.opts.guard?.(kind, current?.data ?? null, data) ?? null
          if (refused && current) {
            // Keep what the file said beside it, and put the protected version back.
            const stamp = (this.opts.now?.() ?? new Date()).toISOString().replace(/[:.]/g, '-')
            await this.folder.writeText(`${dir}/${row.id}.conflict-${stamp}.json`, text)
            await this.writeLocal(current)
            report.problems.push(`${path}: ${refused} The edit was kept beside it as a .conflict file.`)
            continue
          }
          if (!current && (await this.opts.isOffloaded?.(kind, row.id, hash))) await this.cache.putLocal(kind, data)
          else await this.cache.write(kind, data)
          report.imported++
        }
        await this.setMirrored(path, hash)
      }

      // A file that was mirrored before and is now gone was deleted on the Mac.
      for (const rec of await this.cache.list(kind)) {
        if (seen.has(rec.id) || !isSafeId(rec.id) || report.notDownloaded.includes(this.pathFor(kind, rec.id))) continue
        if (await this.mirrored(this.pathFor(kind, rec.id))) gone.push({ kind, id: rec.id })
      }
    }

    if (gone.length > BULK_DELETE_LIMIT) {
      report.held = gone.length
      this.setHeld({ source: 'folder', items: gone })
    } else {
      for (const g of gone) await this.forgetFile(g.kind, g.id)
      report.removed = gone.length
      if (this.held?.source === 'folder') this.setHeld(null)
    }
    return report
  }

  /** A file deleted on the Mac: retire the record everywhere else. */
  private async forgetFile(kind: Kind, id: string) {
    await this.cache.remove(kind, id)
    await this.setMirrored(this.pathFor(kind, id), null)
  }

  /**
   * Answers a held deletion. `apply` does the deletions; `undo` reverses the
   * cause instead: files that vanished from the folder are written back, and
   * records the server retired are published again.
   */
  async resolveHeld(choice: 'apply' | 'undo') {
    const held = this.held
    if (!held) return
    for (const { kind, id } of held.items) {
      const rec = await this.cache.get(kind, id)
      if (held.source === 'folder') {
        if (choice === 'apply') await this.forgetFile(kind, id)
        else if (rec && !rec.deleted) await this.writeLocal(rec)
      } else if (choice === 'apply') {
        await this.removeLocal(kind, id)
      } else if (rec) {
        await this.writeLocal(await this.cache.write(kind, { ...rec.data, deleted_at: null }))
      }
    }
    this.setHeld(null)
  }

  /** Writes records that came from the server into the folder. Returns paths of conflict copies. */
  async exportToFolder(records: LocalRecord[]): Promise<string[]> {
    const conflicts: string[] = []
    const removals: LocalRecord[] = []
    const runIds = new Set<string>()
    for (const rec of records) {
      if (!isSafeId(rec.id)) continue // never becomes a file name
      if (rec.kind === 'runs') runIds.add(rec.id)
      else if (rec.kind === 'run_entries') {
        if (isSafeId(rec.data.run_id)) runIds.add(rec.data.run_id)
      } else if (RULES[rec.kind].folderAuthored) {
        const c = await this.exportAuthored(rec)
        if (c === 'remove') removals.push(rec)
        else if (c) conflicts.push(c)
      }
    }
    if (removals.length > BULK_DELETE_LIMIT) {
      this.setHeld({ source: 'server', items: removals.map((r) => ({ kind: r.kind, id: r.id })) })
    } else {
      for (const rec of removals) await this.removeLocal(rec.kind, rec.id)
    }
    for (const runId of runIds) await this.exportRun(runId)
    return conflicts
  }

  /** Writes everything in the cache that the folder does not have yet (e.g. after connecting a folder). */
  async exportAll(): Promise<string[]> {
    const all: LocalRecord[] = []
    for (const kind of Object.keys(RULES) as Kind[]) all.push(...(await this.cache.list(kind, { includeDeleted: true })))
    return this.exportToFolder(all)
  }

  /** Writes one authored record. Returns a conflict copy's path, or 'remove' when the server retired a file that is still there. */
  private async exportAuthored(rec: LocalRecord): Promise<string | 'remove' | null> {
    const path = this.pathFor(rec.kind, rec.id)
    const existing = await this.folder.readText(path)
    const known = await this.mirrored(path)
    const existingHash = existing === null ? null : await sha256(existing)

    if (existing !== null && existingHash !== known) {
      // Edited in the folder since we last mirrored it. Folder wins; keep the server copy beside it.
      const stamp = (this.opts.now?.() ?? new Date()).toISOString().replace(/[:.]/g, '-')
      const conflictPath = `${FOLDER_DIRS[rec.kind]}/${rec.id}.conflict-${stamp}.json`
      await this.folder.writeText(conflictPath, fileText(rec.data))
      return conflictPath
    }
    if (rec.deleted) {
      if (existing !== null) return 'remove'
      await this.setMirrored(path, null)
      return null
    }
    if (existing !== null && sameData(existing, rec.data)) return null // keep the user's formatting
    const text = fileText(rec.data)
    if (text !== existing) await this.folder.writeText(path, text)
    await this.setMirrored(path, await sha256(text))
    return null
  }

  /** An edit made in the app on the Mac: written straight to the folder. */
  async writeLocal(rec: LocalRecord) {
    const path = this.pathFor(rec.kind, rec.id)
    if (rec.deleted) {
      await this.folder.remove(path)
      await this.setMirrored(path, null)
      return
    }
    const text = fileText(rec.data)
    await this.folder.writeText(path, text)
    await this.setMirrored(path, await sha256(text))
  }

  /** Takes a file out of the folder for good (a purge, not a soft delete). */
  async removeLocal(kind: Kind, id: string) {
    const path = this.pathFor(kind, id)
    await this.folder.remove(path)
    await this.setMirrored(path, null)
  }

  /** A run in the lab book: its frozen protocol snapshot plus every entry, in order. */
  private async exportRun(runId: string) {
    const run = await this.cache.get('runs', runId)
    if (!run) return
    const entries = (await this.cache.list('run_entries'))
      .filter((e) => e.data.run_id === runId)
      .map((e) => e.data)
      .sort((a, b) => String(a.recorded_at).localeCompare(String(b.recorded_at)) || a.id.localeCompare(b.id))
    await this.folder.writeText(this.pathFor('runs', runId), JSON.stringify({ run: sortedObject(run.data), entries: entries.map(sortedObject) }, null, 2) + '\n')
  }
}
