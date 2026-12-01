import type { Storage } from '../../src/storage/storage'
import type { SyncResult } from '../../src/storage/sync/syncEngine'

/**
 * A test storage that does not sync in the background.
 *
 * The app syncs a second and a half after every change: the folder is read
 * again from end to end, and anything that changed there is imported. That is
 * right in the app and wrong in a test of a page, where it lands in the middle
 * of a click and makes the test's outcome depend on which pass finishes first.
 * Nothing but the test changes the folder here, so there is nothing to find.
 *
 * The folder is read once up front, as it is when the app starts, and the
 * real method is returned for a test that wants a pass of its own.
 */
export async function quietSync(storage: Storage): Promise<() => Promise<SyncResult>> {
  const real = storage.syncNow.bind(storage)
  if (storage.folder.ready) await storage.onFolderConnected()
  storage.syncNow = async () => ({ pushed: 0, rejected: 0, pulled: [], offline: false })
  return real
}
