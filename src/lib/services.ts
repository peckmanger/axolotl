import { createClient } from '@supabase/supabase-js'
import type { AuthBackend } from '../auth/backend'
import { MemoryAuthBackend } from '../auth/memoryBackend'
import { createDemoAuthBackend } from '../demo/auth'
import { seedDemo } from '../demo/seed'
import { MemoryDir, memoryHandleStore } from '../storage/folder/memoryDir'
import { createSupabaseAuthBackend, readResetLink } from '../auth/supabaseBackend'
import { LocalCache } from '../storage/cache'
import { FolderStore } from '../storage/folder/folderStore'
import { browserPicker, folderAccessSupported, type DirHandleLike, type DirectoryPicker } from '../storage/folder/fsTypes'
import { idbHandleStore } from '../storage/folder/idbHandleStore'
import { Storage } from '../storage/storage'
import { MemoryRemote } from '../storage/sync/memoryRemote'
import { createSupabaseRemote, type RemoteStore } from '../storage/sync/remote'
import { config } from './config'
import { createSupabasePush, noPush, type PushApi } from '../notify/pushApi'

// Wires the real implementations together: Supabase in production, the
// in-memory fakes in demo mode.

export interface Services {
  auth: AuthBackend
  remote: RemoteStore
  push: PushApi
  openStorage(userId: string): Promise<Storage>
  mode: 'supabase' | 'demo' | 'demo-site'
}

/** iPadOS/iOS Safari has no folder access; desktop Chrome and Edge do. */
const isAppleMobile = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)

export function createServices(cfg: Exclude<typeof config, { ok: false }> = config as Exclude<typeof config, { ok: false }>): Services {
  let auth: AuthBackend
  let remote: RemoteStore
  let push: PushApi = noPush
  const demoSite = cfg.demo && cfg.site === true
  if (demoSite) {
    auth = createDemoAuthBackend()
    remote = new MemoryRemote()
  } else if (cfg.demo) {
    auth = new MemoryAuthBackend({
      storage: {
        load: () => localStorage.getItem('demo-auth'),
        save: (v) => localStorage.setItem('demo-auth', v),
      },
    })
    remote = new MemoryRemote()
  } else {
    const resetLink = readResetLink()
    const supabase = createClient(cfg.supabase.url, cfg.supabase.key, {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
    })
    auth = createSupabaseAuthBackend(supabase, resetLink)
    remote = createSupabaseRemote(supabase)
    push = createSupabasePush(supabase)
  }

  return {
    auth,
    remote,
    push,
    mode: demoSite ? 'demo-site' : cfg.demo ? 'demo' : 'supabase',
    async openStorage(userId) {
      // One cache per user, so switching accounts never mixes data.
      const cache = await LocalCache.open(`lab-companion:${userId}`)
      if (demoSite) {
        // A folder that only lives in this tab, so the app behaves as it does
        // on a Mac with its lab book connected, and nothing is written anywhere.
        const dir = new MemoryDir('Axolotl demo')
        const folder = new FolderStore(memoryHandleStore(), { supported: true, picker: async () => dir })
        await folder.connect()
        const storage = new Storage(cache, folder, remote)
        await seedDemo(storage)
        return storage
      }
      const demoFolder = cfg.demo && !isAppleMobile() && typeof navigator.storage?.getDirectory === 'function'
      const folder = new FolderStore(idbHandleStore(cache), {
        supported: demoFolder || (folderAccessSupported() && !isAppleMobile()),
        picker: demoFolder ? demoPicker : browserPicker,
      })
      return new Storage(cache, folder, remote)
    },
  }
}

/**
 * Demo mode: "Choose folder" uses the browser's private file system instead
 * of a real folder, so the Mac features can be tried without touching iCloud.
 */
const demoPicker: DirectoryPicker = async () => {
  const root = (await navigator.storage.getDirectory()) as unknown as DirHandleLike
  const dir = (await root.getDirectoryHandle('Axolotl demo', { create: true })) as DirHandleLike & Partial<Pick<DirHandleLike, 'queryPermission'>>
  if (typeof dir.queryPermission !== 'function') {
    Object.assign(dir, { queryPermission: async () => 'granted', requestPermission: async () => 'granted' })
  }
  return dir as DirHandleLike
}
