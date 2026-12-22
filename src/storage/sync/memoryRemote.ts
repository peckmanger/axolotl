import { signedChangeRefusal } from '../../domain/signing'
import type { Kind, Row } from '../kinds'
import { RemoteError, type CloudUsage, type RemoteStore, type ServerRow, type SyncPosition } from './remote'

// An in-memory server with the same rules the Postgres schema enforces:
// server timestamps, locked protocol versions, immutable run snapshots and
// append-only run entries. Used by demo mode and by the sync tests.
export class MemoryRemote implements RemoteStore {
  tables = new Map<Kind, Map<string, ServerRow>>()
  online = true
  private clock = Date.parse('2026-01-01T00:00:00Z')

  private table(kind: Kind) {
    if (!this.tables.has(kind)) this.tables.set(kind, new Map())
    return this.tables.get(kind)!
  }

  private tick(): string {
    this.clock = Math.max(this.clock + 1, Date.now())
    return new Date(this.clock).toISOString()
  }

  private check() {
    if (!this.online) throw new RemoteError('Failed to fetch', true)
  }

  async usage(): Promise<CloudUsage[]> {
    this.check()
    const out: CloudUsage[] = []
    for (const [kind, rows] of this.tables) {
      if (!rows.size) continue
      let bytes = 0
      for (const row of rows.values()) bytes += JSON.stringify(row).length
      out.push({ kind, rows: rows.size, bytes })
    }
    return out.sort((a, b) => b.bytes - a.bytes)
  }

  async upsert(kind: Kind, row: Row): Promise<ServerRow> {
    this.check()
    const t = this.table(kind)
    const old = t.get(row.id)
    if (old && kind === 'protocol_versions' && old.locked) {
      for (const k of ['template_id', 'version_no', 'name', 'modules', 'schema_version', 'locked']) {
        if (JSON.stringify(old[k]) !== JSON.stringify(row[k])) throw new RemoteError(`protocol version ${row.id} is locked and cannot be changed`, false)
      }
    }
    if (old && kind === 'runs') {
      for (const k of ['protocol_snapshot', 'protocol_version_id', 'started_at']) {
        if (JSON.stringify(old[k]) !== JSON.stringify(row[k])) throw new RemoteError(`the protocol snapshot of run ${row.id} is immutable`, false)
      }
    }
    if (kind === 'run_entries') throw new RemoteError('run entries are append-only', false)
    if (old && kind === 'experiments') {
      const refused = signedChangeRefusal(old, row)
      if (refused) throw new RemoteError(refused, false)
    }
    const now = this.tick()
    const saved: ServerRow = { ...old, ...row, created_at: old?.created_at ?? now, updated_at: now }
    t.set(row.id, saved)
    return structuredClone(saved)
  }

  async insert(kind: Kind, row: Row): Promise<ServerRow> {
    this.check()
    const t = this.table(kind)
    const old = t.get(row.id)
    if (old) return structuredClone(old)
    if (kind === 'run_entries' && !this.table('runs').has(String(row.run_id))) {
      throw new RemoteError(`run ${String(row.run_id)} does not exist`, false)
    }
    const now = this.tick()
    const saved: ServerRow = { ...row, created_at: now, updated_at: now }
    t.set(row.id, saved)
    return structuredClone(saved)
  }

  async purge(kind: Kind, id: string): Promise<void> {
    this.check()
    // What the server lets go for good: a project, an experiment, a protocol
    // version, and since V2.29.0 the repositories.
    if (!MemoryRemote.PURGEABLE.includes(kind)) throw new RemoteError(`${kind} cannot be deleted`, false)
    this.table(kind).delete(id)
  }

  /** One at a time, by a deliberate purge (see the archive_deletes migration). */
  static readonly PURGEABLE: Kind[] = ['projects', 'experiments', 'protocol_versions', 'recipes', 'reagents', 'reagent_lots', 'plasmids', 'primers', 'instruments', 'storage_units', 'sample_boxes', 'samples']

  /** Kinds the Postgres schema lets the owner delete (see the offload migration). */
  static readonly DELETABLE: Kind[] = ['projects', 'experiments', 'protocol_versions', 'runs', 'run_entries', 'tasks', 'calendar_events', 'notes', 'culture_lines', 'culture_log', 'attachments']

  async purgeMany(kind: Kind, ids: string[]): Promise<void> {
    this.check()
    if (!MemoryRemote.DELETABLE.includes(kind)) throw new RemoteError(`${kind} cannot be deleted`, false)
    if (kind === 'runs' || kind === 'run_entries') {
      for (const id of ids) {
        const run = kind === 'runs' ? this.table('runs').get(id) : this.table('runs').get(String(this.table('run_entries').get(id)?.run_id))
        if (run && run.status !== 'finished' && run.status !== 'abandoned') throw new RemoteError('only a closed run can leave the cloud', false)
      }
    }
    for (const id of ids) this.table(kind).delete(id)
  }

  async listIds(kind: Kind): Promise<string[]> {
    this.check()
    return [...this.table(kind).keys()].sort()
  }

  async changesSince(kind: Kind, after: SyncPosition | null, limit: number): Promise<ServerRow[]> {
    this.check()
    return [...this.table(kind).values()]
      .filter((r) => !after || r.updated_at > after.updatedAt || (r.updated_at === after.updatedAt && r.id > after.id))
      .sort((a, b) => (a.updated_at < b.updated_at ? -1 : a.updated_at > b.updated_at ? 1 : a.id < b.id ? -1 : 1))
      .slice(0, limit)
      .map((r) => structuredClone(r))
  }
}
