import { COMPUTER } from '../lib/platform'
import type { LocalCache, LocalRecord } from './cache'
import { FolderMirror, type HeldDeletes, type ImportReport } from './folderMirror'
import { FolderUnavailableError, type FolderStatus, type FolderStore } from './folder/folderStore'
import { RULES, type Kind, type Row } from './kinds'
import { SyncEngine, type SyncStatus } from './sync/syncEngine'
import type { RemoteStore } from './sync/remote'

// One object the app talks to for data. It knows which device it is on:
//
//   master  Mac with a folder: authored kinds are written to the folder first.
//   viewer  iPhone (or any browser without folder access): run-time view only.
//
// Reads always come from the IndexedDB cache, so screens work offline.

export type DeviceRole = 'master' | 'viewer'

export class ReadOnlyOnThisDeviceError extends Error {
  constructor(kind: Kind) {
    super(`${kind} are edited on the ${COMPUTER}`)
    this.name = 'ReadOnlyOnThisDeviceError'
  }
}

export class Storage {
  readonly sync: SyncEngine
  readonly mirror: FolderMirror
  lastImport: ImportReport | null = null
  lastConflicts: string[] = []
  private heldListeners = new Set<(h: HeldDeletes | null) => void>()

  constructor(
    readonly cache: LocalCache,
    readonly folder: FolderStore,
    remote: RemoteStore,
  ) {
    this.mirror = new FolderMirror(folder, cache, { onHeld: (h) => this.heldListeners.forEach((l) => l(h)) })
    this.sync = new SyncEngine(cache, remote, {
      onPulled: async (records) => {
        if (this.folder.ready) this.lastConflicts = await this.mirror.exportToFolder(records)
      },
    })
  }

  get role(): DeviceRole {
    return this.folder.status.state === 'unsupported' ? 'viewer' : 'master'
  }

  /** Startup: restore the folder (no prompt), then sync. */
  async start(): Promise<FolderStatus> {
    const status = await this.folder.restore()
    await this.sync.refreshCounts()
    void this.syncNow()
    return status
  }

  /** Folder → cache, then push/pull, then server changes → folder. */
  async syncNow() {
    if (this.role === 'master' && this.folder.ready) {
      try {
        this.lastImport = await this.mirror.importFromFolder()
      } catch (e) {
        if (!(e instanceof FolderUnavailableError)) throw e
      }
    }
    return this.sync.sync()
  }

  /** After the user connects or reconnects a folder. */
  async onFolderConnected() {
    if (!this.folder.ready) return
    this.lastImport = await this.mirror.importFromFolder()
    this.lastConflicts = await this.mirror.exportAll()
    await this.sync.sync()
  }

  async list(kind: Kind): Promise<LocalRecord[]> {
    return this.cache.list(kind)
  }

  async get(kind: Kind, id: string) {
    return this.cache.get(kind, id)
  }

  /**
   * Saves a record. On the Mac, authored kinds go to the folder first (it is
   * the master) and fail if the folder is not connected. On the phone, only
   * run-time kinds can be written.
   */
  async save(kind: Kind, row: Row): Promise<LocalRecord> {
    const rule = RULES[kind]
    if (this.role === 'viewer' && !rule.phoneWritable) throw new ReadOnlyOnThisDeviceError(kind)
    if (this.role === 'master' && rule.folderAuthored) {
      if (!this.folder.ready) throw new FolderUnavailableError(this.folder.status)
      const rec = await this.cache.write(kind, row)
      await this.mirror.writeLocal(rec)
      return rec
    }
    const rec = await this.cache.write(kind, row)
    if (this.role === 'master' && this.folder.ready) await this.mirror.exportToFolder([rec])
    return rec
  }

  /**
   * Removes records for good: from the server, from the folder and from this
   * device. Only a deliberate purge uses it, and only for projects and the
   * experiments under them. Everything else is retired with deleted_at so the
   * other devices learn of it.
   *
   * The server goes first: if that fails, nothing local is touched and the
   * caller can try again.
   */
  async purge(kind: Kind, ids: string[]): Promise<void> {
    if (this.role === 'viewer') throw new ReadOnlyOnThisDeviceError(kind)
    for (const id of ids) {
      await this.sync.remote.purge(kind, id)
      if (this.folder.ready) await this.mirror.removeLocal(kind, id)
      await this.cache.purge(kind, id)
    }
    await this.sync.refreshCounts()
  }

  /** Deletions held back because there were too many at once (see FolderMirror). */
  get held(): HeldDeletes | null {
    return this.mirror.held
  }

  onHeld(l: (h: HeldDeletes | null) => void) {
    this.heldListeners.add(l)
    return () => {
      this.heldListeners.delete(l)
    }
  }

  /** The user's answer to held deletions: do them, or put things back. */
  async resolveHeld(choice: 'apply' | 'undo') {
    await this.mirror.resolveHeld(choice)
    void this.syncNow()
  }

  onStatus(l: (s: SyncStatus) => void) {
    return this.sync.subscribe(l)
  }
}
