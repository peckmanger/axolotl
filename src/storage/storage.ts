import { COMPUTER } from '../lib/platform'
import type { LocalCache, LocalRecord } from './cache'
import { FolderMirror, type HeldDeletes, type ImportReport } from './folderMirror'
import { FolderUnavailableError, type FolderStatus, type FolderStore } from './folder/folderStore'
import { inCloud, isLabKind, RULES, type Kind, type Row } from './kinds'
import { LabRuleError, LabSync } from './sync/labSync'
import { ShareSync } from './sync/shareSync'
import { Offloader, type OffloadReport } from './offload'
import { stableStringify } from './stable'
import { SignedRecordError, signedChangeRefusal } from '../domain/signing'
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

/** The demo site (V2.7.0): looking is fine, nothing is saved. */
export class DemoReadOnlyError extends Error {
  constructor() {
    super('This is the Axolotl demo, so changes are not saved.')
    this.name = 'DemoReadOnlyError'
  }
}

export class Storage {
  /** Set on the demo site: every save and delete is refused. */
  readOnly = false

  /**
   * Set from Settings → Backup and security (V2.30.0): this device stops
   * talking to the cloud. Local changes are still saved, and still queued, so
   * switching it back on sends everything that waited. Meant for the phone:
   * "stop syncing to the phone" is the switch for a device you have lost
   * patience with, or lost.
   */
  syncPaused = false

  /** False when the cache lives only in this tab (V2.13.1). */
  get persistent() {
    return this.cache.persistent
  }
  readonly sync: SyncEngine
  readonly mirror: FolderMirror
  readonly offloader: Offloader
  /** The lab library, where the server has one. */
  readonly lab: LabSync | null
  /** What others share with you, and you with them, where the server can. */
  readonly shares: ShareSync | null
  lastOffload: OffloadReport | null = null
  lastImport: ImportReport | null = null
  lastConflicts: string[] = []
  private heldListeners = new Set<(h: HeldDeletes | null) => void>()

  constructor(
    readonly cache: LocalCache,
    readonly folder: FolderStore,
    remote: RemoteStore,
    private opts: { now?: () => number; afterDays?: number } = {},
  ) {
    this.mirror = new FolderMirror(folder, cache, {
      onHeld: (h) => this.heldListeners.forEach((l) => l(h)),
      isOffloaded: (kind, id, hash) => this.offloader.isOffloadedCopy(kind, id, hash),
      guard: (kind, current, next) => (kind === 'experiments' ? signedChangeRefusal(current, next) : null),
    })
    this.sync = new SyncEngine(cache, remote, {
      onPulled: async (records) => {
        if (this.folder.ready) this.lastConflicts = await this.mirror.exportToFolder(records)
        // The Mac offloaded a project: drop what went with it right away.
        if (this.role === 'viewer' && records.some((r) => r.kind === 'projects')) this.reconcileDue = 0
      },
    })
    this.lab = remote.lab ? new LabSync(cache, remote.lab) : null
    this.shares = remote.shared ? new ShareSync(cache, remote.shared) : null
    this.offloader = new Offloader(cache, folder, this.mirror, remote, { ...opts, inUse: () => this.shares?.inUse() ?? Promise.resolve(new Set()) })
  }

  private reconcileDue = 0
  /** How often the Mac looks for things to take out of the cloud, and the phone for things that went. */
  static readonly OFFLOAD_EVERY_MS = 6 * 3_600_000
  static readonly RECONCILE_EVERY_MS = 15 * 60_000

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

  private now() {
    return this.opts.now?.() ?? Date.now()
  }

  /**
   * Folder → cache, then push/pull, then server changes → folder. On the Mac
   * that is followed now and then by offloading; on the phone by dropping
   * what the cloud no longer holds.
   */
  async syncNow() {
    const mac = this.role === 'master' && this.folder.ready
    if (this.syncPaused) {
      // The folder is still the master on the computer, so importing and
      // exporting go on; only the cloud is left alone.
      if (mac) {
        try {
          this.lastImport = await this.mirror.importFromFolder()
        } catch (e) {
          if (!(e instanceof FolderUnavailableError)) throw e
        }
      }
      return { offline: true, pushed: 0, rejected: 0, pulled: [] }
    }
    if (mac) {
      try {
        this.lastImport = await this.mirror.importFromFolder()
        await this.offloader.restoreRuns()
        await this.offloader.reviveTouched()
      } catch (e) {
        if (!(e instanceof FolderUnavailableError)) throw e
      }
    }
    const result = await this.sync.sync()
    if (result.offline) return result
    // After your own, and never in its way: trouble with the lab's items must
    // not look like trouble with yours.
    await this.lab?.sync().catch(() => undefined)
    await this.shares?.sync().catch(() => undefined)
    if (mac && !this.readOnly) await this.shares?.makeCopies((kind, row) => this.save(kind, row)).catch(() => undefined) // tried again next time
    if (mac) {
      const last = (await this.cache.getMeta<number>('offload:last')) ?? 0
      if (this.now() - last >= Storage.OFFLOAD_EVERY_MS) {
        await this.offloadNow().catch(() => undefined) // tried again next time
      }
    } else if (this.role === 'viewer' && this.now() >= this.reconcileDue) {
      this.reconcileDue = this.now() + Storage.RECONCILE_EVERY_MS
      await this.sync.reconcile()
    }
    return result
  }

  /**
   * Takes out of the cloud what has gone quiet (see offload.ts), then sends
   * the project rows that now say so. Mac with a folder only.
   */
  async offloadNow(): Promise<OffloadReport | null> {
    if (this.role !== 'master' || !this.folder.ready) return null
    await this.cleanUpCloudAttachments()
    this.lastOffload = await this.offloader.offload()
    await this.cache.setMeta('offload:last', this.now())
    if (this.lastOffload.projects) await this.sync.sync()
    return this.lastOffload
  }

  /**
   * Attachments used to sync their records. They no longer do: once the
   * folder holds each one, the cloud's copies are removed, once.
   */
  private async cleanUpCloudAttachments() {
    if (await this.cache.getMeta('cloud:attachments-cleared')) return
    const ids = await this.sync.remote.listIds('attachments')
    const safe: string[] = []
    for (const id of ids) {
      const rec = await this.cache.get('attachments', id)
      if (!rec) continue
      if (rec.deleted || (await this.folder.readText(this.mirror.pathFor('attachments', id)).catch(() => null)) !== null) safe.push(id)
    }
    if (safe.length) await this.sync.remote.purgeMany('attachments', safe)
    if (safe.length === ids.length) await this.cache.setMeta('cloud:attachments-cleared', true)
  }

  /** Puts an offloaded project, and everything that went with it, back in the cloud. */
  async bringBack(projectId: string) {
    if (this.role !== 'master' || !this.folder.ready) throw new FolderUnavailableError(this.folder.status)
    await this.offloader.bringBack(projectId)
    void this.syncNow()
  }

  /** After the user connects or reconnects a folder. */
  async onFolderConnected() {
    if (!this.folder.ready) return
    this.offloader.reset()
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
    if (this.readOnly) throw new DemoReadOnlyError()
    const rule = RULES[kind]
    if (this.role === 'viewer' && !rule.phoneWritable) throw new ReadOnlyOnThisDeviceError(kind)
    const existing = await this.cache.get(kind, row.id)
    if (kind === 'experiments') {
      const refused = signedChangeRefusal(existing?.data, row)
      if (refused) throw new SignedRecordError(refused)
    }
    // A file attached before the experiment was signed is part of what was signed.
    if (kind === 'attachments' && existing) {
      const signedAt = (await this.cache.get('experiments', String(existing.data.experiment_ref)))?.data.signed_at
      if (signedAt && String(existing.data.added_at) <= String(signedAt) && stableStringify(existing.data) !== stableStringify(row)) {
        throw new SignedRecordError('This file was attached before the experiment was signed, so it and its marks stay as they are.')
      }
    }
    const shared = this.shares && (!existing || existing.owner) ? await this.shares.ownerFor(kind, row, existing) : null
    if (shared) return this.cache.write(kind, shared.row, shared.of) // somebody else's: it stays out of your folder
    const labOf = isLabKind(kind) && this.lab ? await this.lab.ownerFor(kind, row, existing) : null
    if (labOf) {
      // A labmate's item: checked against the lab's rules, then queued. It is
      // not yours, so it stays out of your folder.
      await this.lab!.checkEdit(row, existing, labOf)
      return this.cache.write(kind, row, { ...labOf, scope: 'lab' })
    }
    // Any edit to an offloaded project is a sign it is in use again: it comes
    // back to the cloud, with everything that went with it (see offload.ts).
    if (kind === 'projects' && existing?.data.offloaded_at && row.offloaded_at !== null) row = { ...row, offloaded_at: null }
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
    if (this.readOnly) throw new DemoReadOnlyError()
    if (this.role === 'viewer') throw new ReadOnlyOnThisDeviceError(kind)
    for (const id of ids) {
      if ((await this.cache.get(kind, id))?.owner) throw new LabRuleError('Only its owner can delete this for good. You can ask them, or an admin can take it out of the lab library.')
    }
    if (kind === 'experiments') {
      for (const id of ids) {
        if ((await this.cache.get(kind, id))?.data.signed_at) throw new SignedRecordError('A signed experiment cannot be removed for good.')
      }
    }
    for (const id of ids) {
      if (inCloud(kind)) await this.sync.remote.purge(kind, id)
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
