import { afterEach, describe, expect, it, vi } from 'vitest'
import { LocalCache } from '../../src/storage/cache'

// V2.13.1. Safari refuses IndexedDB in private browsing, and has long been
// able to leave `open` hanging. Either way the app used to show a blank page
// for ever, so the cache now falls back to one that lives in the tab.

afterEach(() => {
  vi.restoreAllMocks()
})

const row = { id: 't1', title: 'Order FBS' }

describe('when the browser will not open IndexedDB', () => {
  it('falls back to a cache in this tab, and says it is not kept', async () => {
    vi.spyOn(indexedDB, 'open').mockImplementation(() => {
      throw new DOMException('The operation is insecure.', 'SecurityError')
    })
    const cache = await LocalCache.open(`fallback-${crypto.randomUUID()}`)
    expect(cache.persistent).toBe(false)
    // And it is a working cache, not a stub: what goes in comes out.
    await cache.write('tasks', row)
    expect((await cache.list('tasks')).map((r) => r.data.title)).toEqual(['Order FBS'])
    expect(await cache.pending()).toHaveLength(1)
  })

  it('gives up waiting rather than hanging for ever', async () => {
    vi.spyOn(indexedDB, 'open').mockImplementation(() => ({ addEventListener() {}, removeEventListener() {}, onsuccess: null, onerror: null }) as unknown as IDBOpenDBRequest)
    const was = LocalCache.OPEN_TIMEOUT_MS
    LocalCache.OPEN_TIMEOUT_MS = 50
    try {
      const cache = await LocalCache.open(`hang-${crypto.randomUUID()}`)
      expect(cache.persistent).toBe(false)
      await cache.write('tasks', row)
      expect(await cache.list('tasks')).toHaveLength(1)
    } finally {
      LocalCache.OPEN_TIMEOUT_MS = was
    }
  })

  it('uses the real one, and says so, when the browser allows it', async () => {
    const cache = await LocalCache.open(`real-${crypto.randomUUID()}`)
    expect(cache.persistent).toBe(true)
  })
})
