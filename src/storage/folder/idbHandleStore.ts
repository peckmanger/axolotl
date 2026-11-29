import type { LocalCache } from '../cache'
import type { DirHandleLike } from './fsTypes'
import type { HandleStore } from './folderStore'

// FileSystemDirectoryHandle is structured-cloneable, so Chrome can keep it in
// IndexedDB across launches. The permission itself is not kept forever:
// Chrome may ask again after a restart, which is the needs_permission state.
export const FOLDER_META_KEY = 'folder'

export function idbHandleStore(cache: LocalCache): HandleStore {
  return {
    async load() {
      return (await cache.getMeta<{ handle: DirHandleLike; folderId: string }>(FOLDER_META_KEY)) ?? null
    },
    async save(handle, folderId) {
      await cache.setMeta(FOLDER_META_KEY, { handle, folderId })
    },
    async clear() {
      await cache.deleteMeta(FOLDER_META_KEY)
    },
  }
}
