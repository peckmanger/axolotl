import type { LocalCache, LocalRecord } from './cache'
import type { FolderStore } from './folder/folderStore'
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

export const FOLDER_DIRS: Record<Kind, string> = {
  projects: 'projects',
  experiments: 'experiments',
  protocol_versions: 'protocols',
  calendar_events: 'calendar',
  tasks: 'todos',
  runs: 'lab-book/runs',
  run_entries: 'lab-book/runs',
}

const FOLDER_AUTHORED = (Object.keys(RULES) as Kind[]).filter((k) => RULES[k].folderAuthored)

export interface ImportReport {
  imported: number
  removed: number
  conflicts: string[]
  problems: string[]
  notDownloaded: string[]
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
  constructor(
    private folder: FolderStore,
    private cache: LocalCache,
    private opts: { now?: () => Date } = {},
  ) {}

  pathFor(kind: Kind, id: string) {
    return `${FOLDER_DIRS[kind]}/${id}.json`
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
    const report: ImportReport = { imported: 0, removed: 0, conflicts: [], problems: [], notDownloaded: [] }
    for (const kind of FOLDER_AUTHORED) {
      const dir = FOLDER_DIRS[kind]
      const { files, notDownloaded } = await this.folder.list(dir)
      report.notDownloaded.push(...notDownloaded.map((n) => `${dir}/${n}`))
      const seen = new Set<string>()

      for (const name of files) {
        if (!name.endsWith('.json') || name.includes('.conflict-')) continue
        const path = `${dir}/${name}`
        const text = (await this.folder.readText(path))!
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
        seen.add(row.id)
        if (hash === (await this.mirrored(path))) continue

        const current = await this.cache.get(kind, row.id)
        const data = stripServerColumns(row)
        if (!current || stableStringify(current.data) !== stableStringify(data)) {
          await this.cache.write(kind, data)
          report.imported++
        }
        await this.setMirrored(path, hash)
      }

      // A file that was mirrored before and is now gone was deleted on the Mac.
      for (const rec of await this.cache.list(kind)) {
        if (seen.has(rec.id) || report.notDownloaded.includes(this.pathFor(kind, rec.id))) continue
        const path = this.pathFor(kind, rec.id)
        if (await this.mirrored(path)) {
          await this.cache.remove(kind, rec.id)
          await this.setMirrored(path, null)
          report.removed++
        }
      }
    }
    return report
  }

  /** Writes records that came from the server into the folder. Returns paths of conflict copies. */
  async exportToFolder(records: LocalRecord[]): Promise<string[]> {
    const conflicts: string[] = []
    const runIds = new Set<string>()
    for (const rec of records) {
      if (rec.kind === 'runs') runIds.add(rec.id)
      else if (rec.kind === 'run_entries') runIds.add(String(rec.data.run_id))
      else if (RULES[rec.kind].folderAuthored) {
        const c = await this.exportAuthored(rec)
        if (c) conflicts.push(c)
      }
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

  private async exportAuthored(rec: LocalRecord): Promise<string | null> {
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
      if (existing !== null) await this.folder.remove(path)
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
