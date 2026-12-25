import { openDB, type DBSchema, type IDBPDatabase } from 'idb'
import { inCloud, RULES, keepHeld, stripServerColumns, type Kind, type Row } from './kinds'

/** Rejects if the promise has not settled in time, so a hung open cannot hang the app. */
function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(`IndexedDB did not open in ${ms} ms`)), ms)
    p.then(
      (v) => {
        clearTimeout(t)
        resolve(v)
      },
      (e: unknown) => {
        clearTimeout(t)
        reject(e instanceof Error ? e : new Error(String(e)))
      },
    )
  })
}

/**
 * Puts an IndexedDB that lives in memory in place of the browser's, for this
 * tab. Loaded only when the real one is refused, so it costs nothing
 * otherwise.
 *
 * `idb` reaches for the globals, and decides what to wrap with `instanceof`
 * against the global classes, so every one of them is replaced and not only
 * the factory.
 */
async function useMemoryIndexedDB(): Promise<void> {
  const fake = (await import('fake-indexeddb')) as unknown as Record<string, unknown>
  const swap: [string, string][] = [
    ['IDBKeyRange', 'IDBKeyRange'],
    ['IDBRequest', 'IDBRequest'],
    ['IDBOpenDBRequest', 'IDBOpenDBRequest'],
    ['IDBDatabase', 'IDBDatabase'],
    ['IDBTransaction', 'IDBTransaction'],
    ['IDBObjectStore', 'IDBObjectStore'],
    ['IDBIndex', 'IDBIndex'],
    ['IDBCursor', 'IDBCursor'],
    ['IDBCursorWithValue', 'IDBCursorWithValue'],
    ['IDBVersionChangeEvent', 'IDBVersionChangeEvent'],
  ]
  for (const [global, exported] of swap) {
    const value = fake[exported]
    // A window's `indexedDB` is read-only, so each one is replaced rather
    // than assigned to.
    if (value !== undefined) Object.defineProperty(globalThis, global, { value, configurable: true, writable: true })
  }
  // A factory of its own, rather than the module's shared one, so this tab's
  // databases start empty and nothing else can have touched them.
  const Factory = fake.IDBFactory as new () => IDBFactory
  Object.defineProperty(globalThis, 'indexedDB', { value: new Factory(), configurable: true, writable: true })
}

// The IndexedDB cache every device keeps, so the app works offline.
//
//   records  the latest known version of each row, by [kind, id]
//   outbox   local writes waiting to be sent, in order
//   meta     small values: sync cursors, the folder handle, mirror hashes

export interface LocalRecord {
  kind: Kind
  id: string
  /** The row as the app sees it, without server columns. */
  data: Row
  /** Server updated_at of the last version seen from the server. */
  serverUpdatedAt: string | null
  deleted: boolean
  /** True while a local change is waiting in the outbox. */
  dirty: boolean
  /**
   * Whose it is, when it is not yours: a labmate's item from the lab library
   * (V2.32.0). Never written to your folder, and left out of `list` unless
   * the caller asks for the lab's items too.
   */
  owner?: string
  /** The lab whose library it is in, yours or a labmate's. */
  lab?: string
  /** Who added it, when that is not its owner (a lot opened by a labmate). */
  addedBy?: string
  /** Who changed it last, when that is not its owner. */
  changedBy?: string
  /** Somebody else's, and shared with you in person (V2.34.0). It can be in your lab's library as well. */
  shared?: true
}

type Marks = Pick<LocalRecord, 'owner' | 'lab' | 'addedBy' | 'changedBy' | 'shared'>
/** Whose a record is, when it is not yours, and which way it reached you. */
export interface Foreign {
  owner: string
  lab?: string
  shared?: true
  /** The way a change goes back up. */
  scope: 'lab' | 'shared'
}

const text = (v: unknown) => (typeof v === 'string' && v ? v : undefined)

/**
 * What the server says about whose a row is. `mine` leaves the owner out. For
 * somebody else's, `lab` and `shared` say how it reached this device, and the
 * other way's mark stays: what is shared with you may be in another lab's
 * library, which is not yours.
 */
function belongs(raw: Record<string, unknown>, from: 'mine' | 'lab' | 'shared', before?: LocalRecord): Marks {
  const out: Marks = {}
  const mine = from === 'mine'
  const owner = text(raw.owner)
  const lab = text(raw.lab_id)
  const by = text(raw.added_by)
  if (!mine && owner) out.owner = owner
  if (lab && (from !== 'shared' || before?.lab)) out.lab = lab
  if (!mine && (from === 'shared' || before?.shared)) out.shared = true
  if (by && by !== owner) out.addedBy = by
  const changed = text(raw.changed_by)
  if (changed && changed !== owner) out.changedBy = changed
  return out
}

export interface OutboxItem {
  seq?: number
  kind: Kind
  id: string
  op: 'upsert' | 'insert'
  row: Row
  queuedAt: string
  attempts: number
  lastError?: string
  /** Rejected by the server for a reason retrying won't fix. Kept for the user to see. */
  failed?: boolean
  /** A labmate's item: sent as a change to the lab library, not as a row of your own. */
  lab?: true
  /** The same for something shared with you in person. */
  shared?: true
}

interface Schema extends DBSchema {
  records: { key: [Kind, string]; value: LocalRecord; indexes: { kind: Kind } }
  outbox: { key: number; value: OutboxItem; indexes: { key: [Kind, string] } }
  meta: { key: string; value: unknown }
}

export class LocalCache {
  private listeners = new Set<(kinds: Set<Kind>) => void>()
  private metaListeners = new Set<(key: string) => void>()
  /** Tells other tabs and windows of the app (same database) what changed. */
  private channel: BroadcastChannel | null = null

  /**
   * False when the browser would not give us IndexedDB and the app is running
   * on a cache that lives only in this tab (V2.13.1). Everything works;
   * nothing survives a reload.
   */
  readonly persistent: boolean = true

  private constructor(
    private db: IDBPDatabase<Schema>,
    name: string,
    persistent = true,
  ) {
    this.persistent = persistent
    try {
      this.channel = new BroadcastChannel(`axolotl-cache:${name}`)
      this.channel.onmessage = (e: MessageEvent<Kind[] | { meta: string }>) => {
        if (!Array.isArray(e.data)) {
          const { meta } = e.data
          this.metaListeners.forEach((l) => l(meta))
          return
        }
        const set = new Set(e.data)
        if (set.size) this.listeners.forEach((l) => l(set))
      }
    } catch {
      this.channel = null
    }
  }

  /** How long to wait for IndexedDB before deciding this browser will not open it. */
  static OPEN_TIMEOUT_MS = 8000

  static async open(name = 'lab-companion'): Promise<LocalCache> {
    const make = () =>
      openDB<Schema>(name, 1, {
        upgrade(db) {
          const records = db.createObjectStore('records', { keyPath: ['kind', 'id'] })
          records.createIndex('kind', 'kind')
          const outbox = db.createObjectStore('outbox', { keyPath: 'seq', autoIncrement: true })
          outbox.createIndex('key', ['kind', 'id'])
          db.createObjectStore('meta')
        },
      })

    // Safari refuses IndexedDB in private browsing and with some privacy
    // settings, and has long been able to leave `open` hanging for ever. The
    // app used to show a blank page in both cases, because nothing could be
    // opened and nothing said so. Rather than that, it falls back to a cache
    // that lives only in this tab (V2.13.1).
    try {
      if (typeof indexedDB === 'undefined') throw new Error('this browser has no IndexedDB')
      return new LocalCache(await withTimeout(make(), LocalCache.OPEN_TIMEOUT_MS), name)
    } catch {
      await useMemoryIndexedDB()
      return new LocalCache(await make(), name, false)
    }
  }

  close() {
    this.channel?.close()
    this.db.close()
  }

  /** Called with the kinds that changed after any write or remote apply. */
  subscribe(listener: (kinds: Set<Kind>) => void) {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  private held = new Map<Kind, { depth: number; changed: boolean }>()

  /**
   * Many writes of one kind, told as one (V2.36.0). Every list on the page is
   * read again after each change it hears of, so three hundred changes to a
   * library of three hundred were ninety thousand records read. Other kinds
   * are told as always.
   */
  async together<T>(kind: Kind, work: () => Promise<T>): Promise<T> {
    const hold = this.held.get(kind) ?? { depth: 0, changed: false }
    this.held.set(kind, hold)
    hold.depth++
    try {
      return await work()
    } finally {
      if (--hold.depth === 0) {
        this.held.delete(kind)
        if (hold.changed) this.emit([kind])
      }
    }
  }

  private emit(kinds: Iterable<Kind>) {
    const set = new Set(kinds)
    for (const [kind, hold] of this.held) if (set.delete(kind)) hold.changed = true
    if (!set.size) return
    this.listeners.forEach((l) => l(set))
    try {
      this.channel?.postMessage([...set])
    } catch {
      // channel closed
    }
  }

  async get(kind: Kind, id: string): Promise<LocalRecord | undefined> {
    return this.db.get('records', [kind, id])
  }

  /** Your own records; with `lab`, the lab library's as well, and with `shared`, what others share with you. */
  async list(kind: Kind, opts: { includeDeleted?: boolean; lab?: boolean; shared?: boolean } = {}): Promise<LocalRecord[]> {
    const all = await this.db.getAllFromIndex('records', 'kind', kind)
    return all.filter((r) => (opts.includeDeleted || !r.deleted) && (!r.owner || (opts.lab && r.lab) || (opts.shared && r.shared)))
  }

  /**
   * Saves a local change and queues it for the server in one transaction, so
   * a crash can never leave a change that is saved but not queued.
   */
  async write(kind: Kind, row: Row, of?: Foreign): Promise<LocalRecord> {
    const op = RULES[kind].write
    const tx = this.db.transaction(['records', 'outbox'], 'readwrite')
    const existing = await tx.objectStore('records').get([kind, row.id])
    const data = keepHeld(kind, stripServerColumns(row), existing?.data)
    if (op === 'insert' && existing) {
      tx.done.catch(() => undefined) // the abort below rejects it; that is expected
      tx.abort()
      throw new Error(`${kind} ${data.id} is append-only and already exists`)
    }
    const record: LocalRecord = {
      kind,
      id: data.id,
      data,
      serverUpdatedAt: existing?.serverUpdatedAt ?? null,
      deleted: data.deleted_at != null,
      dirty: true,
    }
    const owner = existing?.owner ?? of?.owner
    const lab = existing?.lab ?? of?.lab
    const shared = existing?.shared ?? of?.shared
    if (owner) record.owner = owner
    if (lab) record.lab = lab
    if (shared) record.shared = true
    if (existing?.addedBy) record.addedBy = existing.addedBy
    if (existing?.changedBy) record.changedBy = existing.changedBy
    if (!inCloud(kind)) record.dirty = false
    await tx.objectStore('records').put(record)
    if (!inCloud(kind)) {
      // Kept on this device and in the folder only: nothing to send.
      await tx.done
      this.emit([kind])
      return record
    }

    // Coalesce: a newer upsert replaces one that has not been tried yet.
    const outbox = tx.objectStore('outbox')
    const queued = op === 'upsert' ? await outbox.index('key').getAll([kind, data.id]) : []
    const replaceable = queued.find((q) => q.attempts === 0 && !q.failed)
    const item: OutboxItem = { kind, id: data.id, op, row: data, queuedAt: new Date().toISOString(), attempts: 0, ...(owner ? { [of?.scope ?? (lab ? 'lab' : 'shared')]: true as const } : {}) }
    if (replaceable) await outbox.put({ ...item, seq: replaceable.seq })
    else await outbox.add(item)
    await tx.done
    this.emit([kind])
    return record
  }

  /** Soft delete: the row stays, with deleted_at set, so other devices learn of it. */
  async remove(kind: Kind, id: string) {
    const existing = await this.get(kind, id)
    if (!existing) return
    await this.write(kind, { ...existing.data, deleted_at: new Date().toISOString() })
  }

  /**
   * Stores a record that is already safe elsewhere (the folder) without
   * sending it anywhere: used for records the cloud no longer holds.
   */
  async putLocal(kind: Kind, row: Row): Promise<LocalRecord> {
    const data = stripServerColumns(row)
    const existing = await this.get(kind, data.id)
    const record: LocalRecord = { kind, id: data.id, data, serverUpdatedAt: existing?.serverUpdatedAt ?? null, deleted: data.deleted_at != null, dirty: false }
    if (existing?.lab) record.lab = existing.lab
    await this.db.put('records', record)
    this.emit([kind])
    return record
  }

  /**
   * Queues a record that is already in the cache to be sent again, as it is,
   * at the end of the outbox (anything already queued for it is replaced).
   * Brings an offloaded record back to the cloud; going last keeps parents
   * ahead of children when the caller requeues parents first.
   */
  async requeue(kind: Kind, id: string) {
    if (!inCloud(kind)) return
    const tx = this.db.transaction(['records', 'outbox'], 'readwrite')
    const rec = await tx.objectStore('records').get([kind, id])
    if (!rec) return tx.done
    const outbox = tx.objectStore('outbox')
    for (const q of await outbox.index('key').getAll([kind, id])) if (q.seq !== undefined) await outbox.delete(q.seq)
    await outbox.add({ kind, id, op: RULES[kind].write, row: rec.data, queuedAt: new Date().toISOString(), attempts: 0, ...(rec.owner ? { [rec.lab ? 'lab' : 'shared']: true as const } : {}) })
    await tx.objectStore('records').put({ ...rec, dirty: true })
    await tx.done
  }

  /** Is anything queued for this record? */
  async isQueued(kind: Kind, id: string): Promise<boolean> {
    return (await this.db.countFromIndex('outbox', 'key', [kind, id])) > 0
  }

  /**
   * Hard delete: the row and anything queued for it are dropped. Only used by
   * a deliberate purge; ordinary deletes are soft, so other devices learn of
   * them through the usual sync.
   */
  async purge(kind: Kind, id: string) {
    const tx = this.db.transaction(['records', 'outbox'], 'readwrite')
    await tx.objectStore('records').delete([kind, id])
    for (const q of await tx.objectStore('outbox').index('key').getAll([kind, id])) if (q.seq !== undefined) await tx.objectStore('outbox').delete(q.seq)
    await tx.done
    this.emit([kind])
  }

  /**
   * Somebody else's item no longer reaches you this way. It goes from this
   * device, with any change still waiting, unless it reaches you another way.
   */
  async letGo(kind: Kind, id: string, way: 'lab' | 'shared') {
    const rec = await this.get(kind, id)
    if (!rec?.owner) return
    if (!(way === 'lab' ? rec.shared : rec.lab)) return this.purge(kind, id)
    delete rec[way]
    await this.db.put('records', rec)
    this.emit([kind])
  }

  /**
   * Applies rows from the server. A row with a local change still queued is
   * left alone: the queued change goes up next and wins.
   * Returns the records that changed.
   */
  async applyRemote(kind: Kind, rows: Record<string, unknown>[], from: 'mine' | 'lab' | 'shared' = 'mine'): Promise<LocalRecord[]> {
    const changed: LocalRecord[] = []
    const tx = this.db.transaction(['records', 'outbox'], 'readwrite')
    for (const raw of rows) {
      const data = stripServerColumns(raw)
      const serverUpdatedAt = String(raw.updated_at)
      const pending = await tx.objectStore('outbox').index('key').count([kind, data.id])
      if (pending > 0) continue
      const existing = await tx.objectStore('records').get([kind, data.id])
      if (existing && existing.serverUpdatedAt && existing.serverUpdatedAt >= serverUpdatedAt) {
        // The same row, reaching you a second way: remember that one too.
        const marks = belongs(raw, from, existing)
        if (from === 'mine' || !existing.owner || (!!marks.lab === !!existing.lab && !!marks.shared === !!existing.shared)) continue
        await tx.objectStore('records').put({ ...existing, ...marks })
        continue
      }
      const record: LocalRecord = { kind, id: data.id, data, serverUpdatedAt, deleted: data.deleted_at != null, dirty: false, ...belongs(raw, from, existing) }
      await tx.objectStore('records').put(record)
      changed.push(record)
    }
    await tx.done
    this.emit(changed.map((c) => c.kind))
    return changed
  }

  // ----------------------------------------------------------- outbox

  async pending(): Promise<OutboxItem[]> {
    return (await this.db.getAll('outbox')).filter((i) => !i.failed)
  }

  async failed(): Promise<OutboxItem[]> {
    return (await this.db.getAll('outbox')).filter((i) => i.failed)
  }

  async pendingCount(): Promise<number> {
    return (await this.pending()).length
  }

  /** The server accepted an item. Stores the server's version of the row. */
  async acknowledge(seq: number, serverRow: Record<string, unknown>) {
    const tx = this.db.transaction(['records', 'outbox'], 'readwrite')
    const item = await tx.objectStore('outbox').get(seq)
    if (!item) return tx.done
    await tx.objectStore('outbox').delete(seq)
    const stillQueued = await tx.objectStore('outbox').index('key').count([item.kind, item.id])
    const rec = await tx.objectStore('records').get([item.kind, item.id])
    if (rec) {
      rec.serverUpdatedAt = String(serverRow.updated_at ?? rec.serverUpdatedAt)
      if (stillQueued === 0) {
        rec.dirty = false
        rec.data = stripServerColumns(serverRow)
        rec.deleted = rec.data.deleted_at != null
        const now = belongs(serverRow, !rec.owner ? 'mine' : item.shared ? 'shared' : 'lab', rec)
        delete rec.lab
        delete rec.addedBy
        delete rec.changedBy
        Object.assign(rec, now)
      }
      await tx.objectStore('records').put(rec)
    }
    await tx.done
  }

  async markAttempt(seq: number, error: string, permanent: boolean) {
    const item = await this.db.get('outbox', seq)
    if (!item) return
    await this.db.put('outbox', { ...item, attempts: item.attempts + 1, lastError: error, failed: permanent })
  }

  /** Drops a failed item and lets the server's version of the row win again. */
  async discardFailed(seq: number) {
    const item = await this.db.get('outbox', seq)
    if (!item) return
    await this.db.delete('outbox', seq)
    const rec = await this.get(item.kind, item.id)
    if (rec) await this.db.put('records', { ...rec, dirty: false, serverUpdatedAt: null })
    this.emit([item.kind])
  }

  // ----------------------------------------------------------- meta

  async getMeta<T>(key: string): Promise<T | undefined> {
    return (await this.db.get('meta', key)) as T | undefined
  }

  async setMeta(key: string, value: unknown) {
    await this.db.put('meta', value, key)
    this.metaListeners.forEach((l) => l(key))
    try {
      this.channel?.postMessage({ meta: key })
    } catch {
      // channel closed
    }
  }

  /** Hears about a small value being rewritten, here or in another window. */
  subscribeMeta(listener: (key: string) => void) {
    this.metaListeners.add(listener)
    return () => {
      this.metaListeners.delete(listener)
    }
  }

  async deleteMeta(key: string) {
    await this.db.delete('meta', key)
  }

  /** Throws away everything waiting to be sent. The demo seed uses it: its records are not the user's changes. */
  async clearOutbox() {
    const tx = this.db.transaction(['records', 'outbox'], 'readwrite')
    await tx.objectStore('outbox').clear()
    for (const r of await tx.objectStore('records').getAll()) if (r.dirty) await tx.objectStore('records').put({ ...r, dirty: false })
    await tx.done
  }

  /**
   * Wipes cached data, e.g. on sign-out, so the next user starts clean.
   * Meta keys in `keep` (such as the remembered folder) survive.
   */
  async clearAll(keep: string[] = []) {
    const tx = this.db.transaction(['records', 'outbox', 'meta'], 'readwrite')
    const meta = tx.objectStore('meta')
    for (const key of await meta.getAllKeys()) if (!keep.includes(String(key))) await meta.delete(key)
    await Promise.all([tx.objectStore('records').clear(), tx.objectStore('outbox').clear(), tx.done])
    this.emit(Object.keys(RULES) as Kind[])
  }
}
