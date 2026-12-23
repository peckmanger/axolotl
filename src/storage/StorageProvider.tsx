import { COMPUTER } from '../lib/platform'
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react'
import { backupSettings } from '../lib/backupStore'
import type { LocalRecord } from './cache'
import type { FolderStatus } from './folder/folderStore'
import { RULES, type Kind } from './kinds'
import type { Storage } from './storage'
import type { SyncStatus } from './sync/syncEngine'

interface StorageCtx {
  storage: Storage
  folder: FolderStatus
  sync: SyncStatus
  online: boolean
}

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
export function useOptionalRecords(kind: Kind, opts: { lab?: boolean } = {}): LocalRecord[] {
  const lab = !!opts.lab
  const storage = useOptionalStorage()
  const [records, setRecords] = useState<LocalRecord[]>([])
  useEffect(() => {
    if (!storage) return
    const load = () => void storage.cache.list(kind, { lab }).then(setRecords)
    load()
    return storage.cache.subscribe((kinds) => kinds.has(kind) && load())
  }, [storage, kind, lab])
  return records
}

/**
 * Live list of cached records of one kind. Re-reads when that kind changes.
 * Yours only, unless `lab` asks for the lab library's as well.
 */
export function useRecords(kind: Kind, opts: { includeDeleted?: boolean; lab?: boolean } = {}): LocalRecord[] {
  const { storage } = useStorage()
  const [records, setRecords] = useState<LocalRecord[]>([])
  const includeDeleted = !!opts.includeDeleted
  const lab = !!opts.lab
  const load = useCallback(() => void storage.cache.list(kind, { includeDeleted, lab }).then(setRecords), [storage, kind, includeDeleted, lab])
  useEffect(() => {
    load()
    return storage.cache.subscribe((kinds) => kinds.has(kind) && load())
  }, [storage, kind, load])
  return records
}

/** True when this device may edit what the Mac authors: a Mac with its folder connected. */
export function useCanAuthor(): { canAuthor: boolean; reason: string | null } {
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
