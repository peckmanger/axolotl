import { COMPUTER } from '../lib/platform'
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import { backupSettings } from '../lib/backupStore'
import type { LocalRecord } from './cache'
import type { FolderStatus } from './folder/folderStore'
import { RULES, SHARED_KINDS, type Kind } from './kinds'
import type { Storage } from './storage'
import type { SyncStatus } from './sync/syncEngine'

interface StorageCtx {
  storage: Storage
  folder: FolderStatus
  sync: SyncStatus
  online: boolean
}

/**
 * Set around a page that shows something shared with you (V2.34.0): inside it
 * `useRecords` lists what that person shares instead of your own, so the pages
 * for projects, experiments and runs work the same on both.
 */
export interface ScopeOfOther {
  owner: string
  /** The owner's name. */
  name: string
  /** May what this page is about be changed? */
  edit: boolean
  /** A number of theirs as it reads in your list: 0003-0000-0002 is C1-0-2. */
  number: (code: string) => string
}
export const OtherScope = createContext<ScopeOfOther | null>(null)
export const useOther = () => useContext(OtherScope)
/** Your own calendar stays yours everywhere; the rest of what can be shared follows the page. */
const followsPage = (kind: Kind) => kind !== 'calendar_events' && (SHARED_KINDS as readonly Kind[]).includes(kind)

const Ctx = createContext<StorageCtx | null>(null)
const SYNC_EVERY_MS = 60_000

export function StorageProvider({ storage, children }: { storage: Storage; children: ReactNode }) {
  const [folder, setFolder] = useState<FolderStatus>(storage.folder.status)
  const [sync, setSync] = useState<SyncStatus>(storage.sync.status)
  const [online, setOnline] = useState(navigator.onLine)

  useEffect(() => {
    // Settings → Backup and security can stop this device syncing (V2.30.0).
    storage.syncPaused = backupSettings().syncPaused
    const offFolder = storage.folder.subscribe(setFolder)
    const offSync = storage.onStatus(setSync)
    void storage.start()

    let debounce: ReturnType<typeof setTimeout> | undefined
    const offCache = storage.cache.subscribe(() => {
      void storage.sync.refreshCounts()
      clearTimeout(debounce)
      debounce = setTimeout(() => void storage.syncNow(), 1500)
    })
    const goOnline = () => {
      setOnline(true)
      void storage.syncNow()
    }
    const goOffline = () => setOnline(false)
    const onVisible = () => document.visibilityState === 'visible' && void storage.syncNow()
    window.addEventListener('online', goOnline)
    window.addEventListener('offline', goOffline)
    document.addEventListener('visibilitychange', onVisible)
    const timer = setInterval(() => document.visibilityState === 'visible' && void storage.syncNow(), SYNC_EVERY_MS)

    return () => {
      offFolder()
      offSync()
      offCache()
      clearTimeout(debounce)
      clearInterval(timer)
      window.removeEventListener('online', goOnline)
      window.removeEventListener('offline', goOffline)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [storage])

  return <Ctx.Provider value={{ storage, folder, sync, online }}>{children}</Ctx.Provider>
}

export function useStorage() {
  const c = useContext(Ctx)
  if (!c) throw new Error('useStorage outside StorageProvider')
  return c
}

/** The storage when there is one: for parts (a calculator) that also work without it. */
export function useOptionalStorage(): Storage | null {
  return useContext(Ctx)?.storage ?? null
}

/** Like useRecords, but an empty list outside a StorageProvider instead of an error. */
export function useOptionalRecords(kind: Kind, opts: { lab?: boolean; shared?: boolean } = {}): LocalRecord[] {
  const lab = !!opts.lab
  const shared = !!opts.shared
  const storage = useOptionalStorage()
  const [records, setRecords] = useState<LocalRecord[]>([])
  useEffect(() => {
    if (!storage) return
    let live = true
    const load = () => void storage.cache.list(kind, { lab, shared }).then((all) => live && setRecords(all))
    load()
    const stop = storage.cache.subscribe((kinds) => kinds.has(kind) && load())
    return () => {
      live = false
      stop()
    }
  }, [storage, kind, lab, shared])
  return records
}

/**
 * Live list of cached records of one kind. Re-reads when that kind changes.
 * Yours only, unless `lab` asks for the lab library's as well, or `shared` for
 * what others share with you.
 */
export function useRecords(kind: Kind, opts: { includeDeleted?: boolean; lab?: boolean; shared?: boolean } = {}): LocalRecord[] {
  const { storage } = useStorage()
  const [records, setRecords] = useState<LocalRecord[]>([])
  const includeDeleted = !!opts.includeDeleted
  const lab = !!opts.lab
  const other = useOther()
  const theirs = other && !lab && followsPage(kind) ? other.owner : null
  const shared = !!opts.shared || !!theirs
  useEffect(() => {
    // An answer that comes after the page closed, or asked for something else, is dropped.
    let live = true
    const load = () =>
      void storage.cache.list(kind, { includeDeleted, lab, shared }).then((all) => live && setRecords(theirs ? all.filter((r) => r.owner === theirs) : all))
    load()
    const stop = storage.cache.subscribe((kinds) => kinds.has(kind) && load())
    return () => {
      live = false
      stop()
    }
  }, [storage, kind, includeDeleted, lab, shared, theirs])
  return records
}

/** True when this device may edit what the Mac authors: a Mac with its folder connected. */
export function useCanAuthor(): { canAuthor: boolean; reason: string | null } {
  const other = useOther()
  const mine = useCanAuthorOwn()
  return mine.canAuthor && other && !other.edit ? { canAuthor: false, reason: `${other.name} shared this with you to read.` } : mine
}

/** May this device author things of your own, whatever the page is showing? */
export function useCanAuthorOwn(): { canAuthor: boolean; reason: string | null } {
  const { storage, folder } = useStorage()
  if (storage.role === 'viewer') return { canAuthor: false, reason: `Edit this on your ${COMPUTER}. The phone shows what the ${COMPUTER} publishes.` }
  if (folder.state !== 'ready') return { canAuthor: false, reason: 'Connect your lab book folder (Settings → Storage) to make changes.' }
  return { canAuthor: true, reason: null }
}

/**
 * The same question for one kind of record. The phone cannot write a protocol
 * but it can add a calendar entry or tick a to-do, and a screen should offer
 * exactly what the storage layer would accept.
 */
export function useCanWrite(kind: Kind): { canWrite: boolean; reason: string | null } {
  const { storage, folder } = useStorage()
  const other = useOther()
  if (other && ((followsPage(kind) && kind !== 'projects' && kind !== 'experiments' && kind !== 'protocol_versions') || kind === 'attachments'))
    return { canWrite: false, reason: kind === 'attachments' ? `The files stay on ${other.name}’s computer.` : `Only ${other.name} can add these.` }
  if (storage.role === 'viewer')
    return RULES[kind].phoneWritable ? { canWrite: true, reason: null } : { canWrite: false, reason: `Edit this on your ${COMPUTER}. The phone shows what the ${COMPUTER} publishes.` }
  if (RULES[kind].folderAuthored && folder.state !== 'ready')
    return { canWrite: false, reason: 'Connect your lab book folder (Settings → Storage) to make changes.' }
  return { canWrite: true, reason: null }
}

/** useCanWrite where there may be no storage (a test, a calculator alone): false then. */
export function useOptionalCanWrite(kind: Kind): boolean {
  const c = useContext(Ctx)
  if (!c) return false
  if (c.storage.role === 'viewer') return RULES[kind].phoneWritable
  return !RULES[kind].folderAuthored || c.folder.state === 'ready'
}
