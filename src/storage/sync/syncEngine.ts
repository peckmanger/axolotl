import type { LocalCache, LocalRecord, OutboxItem } from '../cache'
import { CLOUD_KINDS, KINDS, inCloud, type Kind } from '../kinds'
import { RemoteError, type RemoteStore, type SyncPosition } from './remote'

export interface SyncStatus {
  state: 'idle' | 'syncing' | 'offline' | 'error'
  lastSyncedAt: string | null
  pending: number
  failed: number
  error: string | null
}

export interface SyncResult {
  pushed: number
  rejected: number
  pulled: LocalRecord[]
  offline: boolean
}

const PAGE = 500
/** Re-read a little before the cursor so a row committed late is not missed. Applying twice is harmless. */
const OVERLAP_MS = 5000

export class SyncEngine {
  private running: Promise<SyncResult> | null = null
  private followUp: Promise<SyncResult> | null = null
  private listeners = new Set<(s: SyncStatus) => void>()
  status: SyncStatus = { state: 'idle', lastSyncedAt: null, pending: 0, failed: 0, error: null }

  constructor(
    private cache: LocalCache,
    readonly remote: RemoteStore,
    private opts: { kinds?: readonly Kind[]; onPulled?: (records: LocalRecord[]) => Promise<void> } = {},
  ) {}

  subscribe(listener: (s: SyncStatus) => void) {
    this.listeners.add(listener)
    listener(this.status)
    return () => {
      this.listeners.delete(listener)
    }
  }

  private set(patch: Partial<SyncStatus>) {
    this.status = { ...this.status, ...patch }
    this.listeners.forEach((l) => l(this.status))
  }

  async refreshCounts() {
    this.set({ pending: await this.cache.pendingCount(), failed: (await this.cache.failed()).length })
  }

  /**
   * Push then pull. If a run is already going, one follow-up run is queued
   * (shared by all callers meanwhile), so a write made during a run is never
   * reported as synced before it was actually sent.
   */
  sync(): Promise<SyncResult> {
    if (this.running) {
      this.followUp ??= this.running.then(
        () => {
          this.followUp = null
          return this.sync()
        },
        () => {
          this.followUp = null
          return this.sync()
        },
      )
      return this.followUp
    }
    this.running = this.run().finally(() => {
      this.running = null
    })
    return this.running
  }

  private async run(): Promise<SyncResult> {
    this.set({ state: 'syncing', error: null })
    const result: SyncResult = { pushed: 0, rejected: 0, pulled: [], offline: false }
    try {
      await this.push(result)
      if (!result.offline) result.pulled = await this.pull()
      if (!result.offline && result.pulled.length && this.opts.onPulled) await this.opts.onPulled(result.pulled)
      await this.refreshCounts()
      if (result.offline) this.set({ state: 'offline' })
      else this.set({ state: this.status.failed ? 'error' : 'idle', lastSyncedAt: new Date().toISOString(), error: this.status.failed ? `${this.status.failed} change(s) were rejected by the server` : null })
    } catch (e) {
      await this.refreshCounts()
      this.set({ state: 'error', error: e instanceof Error ? e.message : String(e) })
    }
    return result
  }

  /** Sends queued writes in order. Stops at the first network failure so order is kept. */
  private async push(result: SyncResult) {
    for (const item of await this.cache.pending()) {
      try {
        const saved = item.lab || item.shared ? await this.foreignUpsert(item) : item.op === 'insert' ? await this.remote.insert(item.kind, item.row) : await this.remote.upsert(item.kind, item.row)
        await this.cache.acknowledge(item.seq!, saved)
        result.pushed++
      } catch (e) {
        const err = e instanceof RemoteError ? e : new RemoteError(String(e), true)
        await this.cache.markAttempt(item.seq!, err.message, !err.retryable)
        if (err.retryable) {
          result.offline = true
          return
        }
        result.rejected++
      }
    }
  }

  /** A change to somebody else's item goes up as such; its owner stays its owner. */
  private foreignUpsert(item: OutboxItem) {
    const way = item.shared ? this.remote.shared : this.remote.lab
    if (!way) throw new RemoteError('This server has no lab library.', false)
    return way.upsert(item.kind, item.row)
  }

  /**
   * The phone's side of offloading: drops what the cloud no longer holds
   * (offloaded or purged on the Mac), and anything that never goes to the
   * cloud at all. A record with a change still queued is kept. Returns how
   * many records were dropped. Network trouble just means "not this time".
   */
  async reconcile(): Promise<number> {
    let dropped = 0
    try {
      for (const kind of KINDS) {
        const local = await this.cache.list(kind, { includeDeleted: true })
        if (!local.length) continue
        const held = inCloud(kind) ? new Set(await this.remote.listIds(kind)) : new Set<string>()
        for (const r of local) {
          if (r.dirty || held.has(r.id)) continue
          if (inCloud(kind) && !r.serverUpdatedAt) continue
          await this.cache.purge(kind, r.id)
          dropped++
        }
      }
    } catch (e) {
      if (!(e instanceof RemoteError) || !e.retryable) throw e
    }
    return dropped
  }

  private async pull(): Promise<LocalRecord[]> {
    const changed: LocalRecord[] = []
    for (const kind of this.opts.kinds ?? CLOUD_KINDS) {
      const key = `cursor:${kind}`
      const saved = (await this.cache.getMeta<string>(key)) ?? null
      // First page starts a little before the saved cursor; later pages use the exact keyset.
      let after: SyncPosition | null = saved ? { updatedAt: new Date(Date.parse(saved) - OVERLAP_MS).toISOString(), id: '' } : null
      for (;;) {
        const rows = await this.remote.changesSince(kind, after, PAGE)
        changed.push(...(await this.cache.applyRemote(kind, rows)))
        if (rows.length === 0) break
        const last = rows[rows.length - 1]
        after = { updatedAt: last.updated_at, id: last.id }
        if (!saved || last.updated_at > saved) await this.cache.setMeta(key, last.updated_at)
        if (rows.length < PAGE) break
      }
    }
    return changed
  }
}
