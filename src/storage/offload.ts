import type { LocalCache, LocalRecord } from './cache'
import type { FolderMirror } from './folderMirror'
import { FolderUnavailableError, MANIFEST_DIR, type FolderStore } from './folder/folderStore'
import { inCloud, type Kind, type Row } from './kinds'
import type { RemoteStore } from './sync/remote'
import { sha256, stableStringify } from './stable'

// Keeping the cloud small.
//
// Supabase only needs what the phone uses day to day. Everything is kept in
// the Mac folder anyway, so the Mac can take things out of the cloud once
// they have gone quiet, and put them back the moment they are touched again:
//
//   * A project nobody has touched for two months, with nothing open in it
//     (no running run, no open to-do, nothing coming up on the calendar, no
//     live culture), goes with its experiments, runs, notes, to-dos and
//     calendar entries. The project row itself stays, marked offloaded_at, so
//     the phone can say where the rest went.
//   * On their own: to-dos done more than two months ago, calendar entries
//     more than two months in the past, cultures ended or frozen more than
//     two months ago (with their log), runs without an experiment that closed
//     more than two months ago, and deletions older than two months (every
//     device has long since heard of them).
//
// Nothing leaves the cloud unless the folder holds the same version of it.
// What was offloaded is listed in the folder (.labcompanion/offloaded.json),
// with the hash of each file, so the Mac knows after a fresh start which
// files to read back in quietly rather than publish again.
//
// Bringing something back is just sending it again: an edit to any offloaded
// record, or "Bring back to phone", queues the record (and for a project,
// everything that went with it).

export const OFFLOAD_AFTER_DAYS = 60
export const OFFLOADED_MESSAGE = 'Offloaded to save storage space - still available on your desktop'
export const LEDGER_PATH = `${MANIFEST_DIR}/offloaded.json`

const DAY = 86_400_000

/** Kinds that can leave the cloud, in the order rows are removed (children first). */
const REMOVE_ORDER: Kind[] = ['run_entries', 'runs', 'notes', 'tasks', 'calendar_events', 'culture_log', 'culture_lines', 'experiments', 'projects']
/** Order to send things back in (parents first, so a run exists before its entries). */
const REVIVE_ORDER: Kind[] = [...REMOVE_ORDER].reverse()

export interface LedgerItem {
  /** When it left the cloud. */
  at: string
  /** The project it went with; null when it went on its own. */
  project: string | null
  /** sha256 of the folder file at the time (for runs and their entries: of the record). */
  hash: string
}

export interface Ledger {
  version: 1
  items: Record<string, LedgerItem>
}

export const ledgerKey = (kind: Kind, id: string) => `${kind}:${id}`
export const parseKey = (key: string) => {
  const i = key.indexOf(':')
  return { kind: key.slice(0, i) as Kind, id: key.slice(i + 1) }
}

export type Records = Partial<Record<Kind, LocalRecord[]>>

const str = (v: unknown) => (typeof v === 'string' ? v : '')
const time = (v: unknown) => {
  const t = Date.parse(str(v))
  return Number.isFinite(t) ? t : 0
}

/**
 * The last moment a record was worked on, as far as can be told. A record
 * still waiting to be sent counts as now; one with no date at all counts as
 * now too, so nothing leaves the cloud on a guess.
 */
export function touchedAt(rec: LocalRecord, now: number): number {
  if (rec.dirty) return now
  const d = rec.data
  const dates = [time(rec.serverUpdatedAt)]
  switch (rec.kind) {
    case 'runs':
      dates.push(time(d.started_at), time(d.finished_at))
      break
    case 'run_entries':
      dates.push(time(d.recorded_at))
      break
    case 'tasks':
      dates.push(time(d.done_at), time(d.due))
      break
    case 'calendar_events':
      dates.push(time(d.day))
      break
    case 'culture_log':
      dates.push(time(d.at))
      break
    case 'culture_lines':
      dates.push(time(d.ended_on), time(d.thawed_on))
      break
    case 'experiments':
      dates.push(time(d.planned_date))
      break
  }
  const t = Math.max(...dates)
  return t || now
}

/** Everything that belongs to a project and goes with it. Sub-projects decide for themselves. */
export function membersOf(projectId: string, all: Records): LocalRecord[] {
  const exps = (all.experiments ?? []).filter((e) => e.data.project_id === projectId)
  const expIds = new Set(exps.map((e) => e.id))
  const runs = (all.runs ?? []).filter((r) => expIds.has(str(r.data.experiment_ref)))
  const runIds = new Set(runs.map((r) => r.id))
  const linked = (r: LocalRecord) => r.data.project_id === projectId || expIds.has(str(r.data.experiment_ref)) || runIds.has(str(r.data.experiment_ref))
  return [
    ...exps,
    ...runs,
    ...(all.run_entries ?? []).filter((e) => runIds.has(str(e.data.run_id))),
    ...(all.tasks ?? []).filter(linked),
    ...(all.calendar_events ?? []).filter(linked),
    ...(all.notes ?? []).filter(linked),
  ]
}

/** Something in this project is part of the day-to-day, so it stays in the cloud however old it is. */
export function isBusy(projectId: string, members: LocalRecord[], all: Records, today: string): boolean {
  for (const m of members) {
    if (m.deleted) continue
    const d = m.data
    if (m.kind === 'runs' && (d.status === 'running' || d.status === 'paused')) return true
    if (m.kind === 'experiments' && d.status === 'running') return true
    if (m.kind === 'tasks' && !d.done) return true
    if (m.kind === 'calendar_events' && (d.rrule || str(d.day) >= today)) return true
  }
  return (all.culture_lines ?? []).some((c) => !c.deleted && c.data.project_id === projectId && c.data.status === 'active')
}

export interface OffloadPlan {
  /** Projects that leave the cloud, with everything that goes with them. */
  projects: { id: string; members: LocalRecord[] }[]
  /** Records that leave on their own. */
  items: LocalRecord[]
}

const localDay = (t: number) => {
  const d = new Date(t)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

/** What can leave the cloud now. Pure: the caller checks the folder and does the work. */
export function planOffload(all: Records, ledger: Ledger, nowMs: number, afterDays = OFFLOAD_AFTER_DAYS, inUse: ReadonlySet<string> = new Set()): OffloadPlan {
  const cutoff = nowMs - afterDays * DAY
  const today = localDay(nowMs)
  const gone = (r: LocalRecord) => !!ledger.items[ledgerKey(r.kind, r.id)]
  const quiet = (r: LocalRecord) => touchedAt(r, nowMs) < cutoff
  const plan: OffloadPlan = { projects: [], items: [] }
  const taken = new Set<string>()
  const take = (r: LocalRecord) => {
    const k = ledgerKey(r.kind, r.id)
    // Something in the lab library is in use by others, however quiet it is here.
    if (taken.has(k) || gone(r) || r.dirty || r.lab || !inCloud(r.kind)) return false
    taken.add(k)
    return true
  }

  // A project somebody works on with you stays, and so does everything under it.
  const parentOf = new Map((all.projects ?? []).map((p) => [p.id, str(p.data.parent_id)]))
  const shared = (id: string): boolean => {
    for (let at = id, n = 0; at && n < 50; at = parentOf.get(at) ?? '', n++) if (inUse.has(at)) return true
    return false
  }

  for (const p of all.projects ?? []) {
    if (p.deleted || p.dirty || p.data.offloaded_at || shared(p.id)) continue
    const members = membersOf(p.id, all)
    if (members.some((m) => inUse.has(m.id))) continue
    if (members.some((m) => m.dirty)) continue
    if (isBusy(p.id, members, all, today)) continue
    if (![p, ...members].every(quiet)) continue
    plan.projects.push({ id: p.id, members: members.filter(take) })
  }

  const inPlannedProject = new Set(plan.projects.flatMap((p) => p.members.map((m) => ledgerKey(m.kind, m.id))))
  const alone = (r: LocalRecord) => !inPlannedProject.has(ledgerKey(r.kind, r.id)) && take(r)

  // Deletions every device has long since heard of.
  for (const kind of REMOVE_ORDER) {
    if (kind === 'projects') continue
    for (const r of all[kind] ?? []) if (r.deleted && quiet(r)) alone(r) && plan.items.push(r)
  }
  for (const t of all.tasks ?? []) if (!t.deleted && t.data.done && time(t.data.done_at) && time(t.data.done_at) < cutoff && quiet(t)) alone(t) && plan.items.push(t)
  for (const e of all.calendar_events ?? []) if (!e.deleted && !e.data.rrule && str(e.data.day) && str(e.data.day) < localDay(cutoff) && quiet(e)) alone(e) && plan.items.push(e)
  for (const c of all.culture_lines ?? []) {
    if (c.deleted || c.data.status === 'active' || !quiet(c)) continue
    const log = (all.culture_log ?? []).filter((l) => l.data.line_id === c.id)
    if (log.some((l) => l.dirty || !quiet(l))) continue
    if (alone(c)) plan.items.push(c, ...log.filter(alone))
  }
  const expIds = new Set((all.experiments ?? []).map((e) => e.id))
  for (const r of all.runs ?? []) {
    if (r.deleted || expIds.has(str(r.data.experiment_ref))) continue
    if (r.data.status !== 'finished' && r.data.status !== 'abandoned') continue
    const entries = (all.run_entries ?? []).filter((e) => e.data.run_id === r.id)
    if (!quiet(r) || entries.some((e) => e.dirty || !quiet(e))) continue
    if (alone(r)) plan.items.push(r, ...entries.filter(alone))
  }
  return plan
}

export interface OffloadReport {
  projects: number
  items: number
  /** Things that could not be checked in the folder, so they stayed in the cloud. */
  skipped: number
}

/**
 * Does the offloading on the Mac. Holds the ledger, checks the folder before
 * anything leaves the cloud, and brings things back when they are touched.
 */
export class Offloader {
  private ledger: Ledger | null = null

  constructor(
    private cache: LocalCache,
    private folder: FolderStore,
    private mirror: FolderMirror,
    private remote: RemoteStore,
    private opts: { now?: () => number; afterDays?: number; inUse?: () => Promise<ReadonlySet<string>> } = {},
  ) {}

  private now() {
    return this.opts.now?.() ?? Date.now()
  }

  async load(): Promise<Ledger> {
    if (this.ledger) return this.ledger
    let ledger: Ledger = { version: 1, items: {} }
    try {
      const text = this.folder.ready ? await this.folder.readText(LEDGER_PATH) : null
      if (text) {
        const parsed = JSON.parse(text) as Ledger
        if (parsed && typeof parsed.items === 'object') ledger = { version: 1, items: parsed.items }
      } else {
        ledger = (await this.cache.getMeta<Ledger>('offload:ledger')) ?? ledger
      }
    } catch {
      ledger = (await this.cache.getMeta<Ledger>('offload:ledger')) ?? ledger
    }
    this.ledger = ledger
    return ledger
  }

  private async saveLedger() {
    const ledger = await this.load()
    await this.cache.setMeta('offload:ledger', ledger)
    if (this.folder.ready) await this.folder.writeText(LEDGER_PATH, JSON.stringify(ledger, null, 2) + '\n')
  }

  /** Forget the ledger held in memory (a different folder was connected). */
  reset() {
    this.ledger = null
  }

  /** Is this folder file the very version that was offloaded? Then it is read back without being sent. */
  async isOffloadedCopy(kind: Kind, id: string, hash: string): Promise<boolean> {
    const item = (await this.load()).items[ledgerKey(kind, id)]
    return !!item && item.hash === hash
  }

  async offloadedProjects(): Promise<Set<string>> {
    const ids = new Set<string>()
    for (const r of await this.cache.list('projects')) if (r.data.offloaded_at) ids.add(r.id)
    return ids
  }

  private async all(): Promise<Records> {
    const out: Records = {}
    for (const kind of REMOVE_ORDER) out[kind] = await this.cache.list(kind, { includeDeleted: true })
    return out
  }

  /**
   * Run before every push on the Mac. Anything offloaded that is queued again
   * (edited in the app or in the folder) brings itself back, and for a
   * project everything that went with it.
   */
  async reviveTouched(): Promise<string[]> {
    const ledger = await this.load()
    const offloaded = await this.offloadedProjects()
    const revive = new Set<string>()
    let changed = false
    // Went on its own: being sent again is all it takes.
    for (const item of await this.cache.pending()) {
      const key = ledgerKey(item.kind, item.id)
      if (ledger.items[key] && !ledger.items[key].project) {
        delete ledger.items[key]
        changed = true
      }
      // A count logged on a culture that had gone, or an entry on a run that
      // had: the parent goes back first, then the record again behind it.
      const rec = item.kind === 'culture_log' || item.kind === 'run_entries' ? await this.cache.get(item.kind, item.id) : null
      if (rec) {
        const parent = item.kind === 'culture_log' ? ledgerKey('culture_lines', str(rec.data.line_id)) : ledgerKey('runs', str(rec.data.run_id))
        const p = ledger.items[parent]
        if (p && !p.project) {
          const { kind, id } = parseKey(parent)
          await this.cache.requeue(kind, id)
          await this.cache.requeue(item.kind, item.id)
          delete ledger.items[parent]
          changed = true
        }
      }
    }
    // A project edited in the app (the save cleared offloaded_at).
    const ledgerProjects = new Set(Object.values(ledger.items).map((i) => i.project).filter((p): p is string => !!p))
    for (const pid of ledgerProjects) {
      const p = await this.cache.get('projects', pid)
      if (p && !p.deleted && !p.data.offloaded_at) revive.add(pid)
    }
    // Anything in an offloaded project that is new or changed since: edited on
    // the Mac (still queued) or added from the phone (a to-do, a note, a run).
    if (offloaded.size) {
      const all = await this.all()
      for (const pid of offloaded) {
        // Everything that was in it when it left is in the ledger, so anything
        // that is not arrived since.
        const members = membersOf(pid, all)
        if (members.some((m) => m.dirty || !ledger.items[ledgerKey(m.kind, m.id)])) revive.add(pid)
      }
    }
    for (const pid of revive) await this.bringBack(pid, { save: false })
    if (changed || revive.size) await this.saveLedger()
    return [...revive]
  }

  /** Puts a project and everything that went with it back in the cloud. */
  async bringBack(projectId: string, opts: { save?: boolean } = {}) {
    const ledger = await this.load()
    const project = await this.cache.get('projects', projectId)
    if (project?.data.offloaded_at) {
      const rec = await this.cache.write('projects', { ...project.data, offloaded_at: null })
      if (this.folder.ready) await this.mirror.writeLocal(rec)
    }
    const keys = Object.entries(ledger.items)
      .filter(([, i]) => i.project === projectId)
      .map(([k]) => parseKey(k))
      .sort((a, b) => REVIVE_ORDER.indexOf(a.kind) - REVIVE_ORDER.indexOf(b.kind))
    for (const { kind, id } of keys) {
      await this.cache.requeue(kind, id)
      delete ledger.items[ledgerKey(kind, id)]
    }
    if (opts.save !== false) await this.saveLedger()
  }

  /** The hash of the folder's copy, if it holds exactly this version of the record. */
  private async folderCopy(rec: LocalRecord): Promise<string | null> {
    if (rec.kind === 'runs' || rec.kind === 'run_entries') {
      const runId = rec.kind === 'runs' ? rec.id : str(rec.data.run_id)
      const text = await this.folder.readText(this.mirror.pathFor('runs', runId))
      if (!text) return null
      try {
        const file = JSON.parse(text) as { run?: Row; entries?: Row[] }
        const held = rec.kind === 'runs' ? file.run : file.entries?.find((e) => e.id === rec.id)
        if (!held || stableStringify(held) !== stableStringify(rec.data)) return null
      } catch {
        return null
      }
      return sha256(stableStringify(rec.data))
    }
    if (rec.deleted) return sha256(stableStringify(rec.data)) // nothing to keep: the record is retired
    const text = await this.folder.readText(this.mirror.pathFor(rec.kind, rec.id))
    if (!text) return null
    try {
      const { owner: _o, created_at: _c, updated_at: _u, ...data } = JSON.parse(text) as Row
      if (stableStringify(data) !== stableStringify(rec.data)) return null
    } catch {
      return null
    }
    return sha256(text)
  }

  /** Takes out of the cloud whatever has gone quiet. Needs the folder. */
  async offload(): Promise<OffloadReport> {
    const report: OffloadReport = { projects: 0, items: 0, skipped: 0 }
    if (!this.folder.ready) return report
    const ledger = await this.load()
    const plan = planOffload(await this.all(), ledger, this.now(), this.opts.afterDays, await this.opts.inUse?.())
    const at = new Date(this.now()).toISOString()

    const send = async (records: LocalRecord[], project: string | null): Promise<boolean> => {
      const hashes = new Map<LocalRecord, string>()
      for (const r of records) {
        let h: string | null = null
        try {
          h = await this.folderCopy(r)
        } catch (e) {
          if (e instanceof FolderUnavailableError) throw e
        }
        if (!h) return false
        hashes.set(r, h)
      }
      for (const kind of REMOVE_ORDER) {
        const ids = records.filter((r) => r.kind === kind).map((r) => r.id)
        if (ids.length) await this.remote.purgeMany(kind, ids)
      }
      for (const r of records) ledger.items[ledgerKey(r.kind, r.id)] = { at, project, hash: hashes.get(r)! }
      return true
    }

    for (const p of plan.projects) {
      if (!(await send(p.members, p.id))) {
        report.skipped++
        continue
      }
      const project = await this.cache.get('projects', p.id)
      if (project) {
        const rec = await this.cache.write('projects', { ...project.data, offloaded_at: at })
        await this.mirror.writeLocal(rec)
      }
      report.projects++
      await this.saveLedger()
    }
    // One record at a time, except a culture or a run, which goes with its log or entries.
    const groups: LocalRecord[][] = []
    for (const r of plan.items) {
      const parent = r.kind === 'culture_log' ? str(r.data.line_id) : r.kind === 'run_entries' ? str(r.data.run_id) : null
      const g = parent ? groups.find((x) => x[0].id === parent) : undefined
      if (g) g.push(r)
      else groups.push([r])
    }
    for (const g of groups) {
      if (await send(g, null)) report.items += g.length
      else report.skipped++
    }
    if (groups.length) await this.saveLedger()
    return report
  }

  /**
   * After a fresh start the cache is empty, and runs are never read from the
   * folder as authored files. Reads offloaded runs back from the lab book so
   * the Mac still shows them.
   */
  async restoreRuns() {
    if (!this.folder.ready) return
    const ledger = await this.load()
    for (const key of Object.keys(ledger.items)) {
      const { kind, id } = parseKey(key)
      if (kind !== 'runs' || (await this.cache.get('runs', id))) continue
      const text = await this.folder.readText(this.mirror.pathFor('runs', id)).catch(() => null)
      if (!text) continue
      try {
        const file = JSON.parse(text) as { run?: Row; entries?: Row[] }
        if (file.run?.id !== id) continue
        await this.cache.putLocal('runs', file.run)
        for (const e of file.entries ?? []) if (ledger.items[ledgerKey('run_entries', e.id)]) await this.cache.putLocal('run_entries', e)
      } catch {
        // a damaged file stays as it is; the Mac just does not show that run
      }
    }
  }

  async counts(): Promise<{ projects: number; items: number }> {
    const ledger = await this.load()
    const items = Object.values(ledger.items)
    return { projects: (await this.offloadedProjects()).size, items: items.length }
  }
}
