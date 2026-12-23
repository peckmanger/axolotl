import type { LocalCache } from '../storage/cache'
import type { Storage } from '../storage/storage'
import { demoRecords } from './data'
import { demoPdf } from './papers'

// Fills a fresh cache with the demo lab and then locks it (V2.7.0).
//
// The records go straight into IndexedDB, not through Storage.save, so they
// never touch a folder or the cloud, and nothing is queued for sync. Once
// they are in, the Storage is marked read-only, so every Save, Delete and
// Archive in the app refuses politely.

const SEEDED = 'demo:seeded'
/** Bumped when the demo data changes, so an old browser copy is replaced. */
const VERSION = 4

/** StrictMode opens the storage twice; the lab is only filled once. */
let filling: Promise<void> | null = null

export async function seedDemo(storage: Storage, now = new Date()): Promise<void> {
  const cache: LocalCache = storage.cache
  filling ??= fill(cache, now)
  await filling
  // Without its PDF the demo still opens; the reader then says the file is not there.
  await demoPdf(storage).catch(() => undefined)
  storage.readOnly = true
}

async function fill(cache: LocalCache, now: Date) {
  if ((await cache.getMeta<number>(SEEDED)) === VERSION) return
  await cache.clearAll()
  for (const { kind, row } of demoRecords(now)) {
    // run_entries are append-only, so a half-finished earlier fill is skipped over.
    if (await cache.get(kind, row.id)) continue
    await cache.write(kind, row)
  }
  // Nothing here is the user's own change, so the outbox starts empty.
  await cache.clearOutbox()
  await cache.setMeta(SEEDED, VERSION)
}
