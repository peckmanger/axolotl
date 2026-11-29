import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react'
import type { LocalRecord } from './cache'
import type { FolderStatus } from './folder/folderStore'
import type { Kind } from './kinds'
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

/** Live list of cached records of one kind. Re-reads when that kind changes. */
export function useRecords(kind: Kind): LocalRecord[] {
  const { storage } = useStorage()
  const [records, setRecords] = useState<LocalRecord[]>([])
  const load = useCallback(() => void storage.list(kind).then(setRecords), [storage, kind])
  useEffect(() => {
    load()
    return storage.cache.subscribe((kinds) => kinds.has(kind) && load())
  }, [storage, kind, load])
  return records
}
