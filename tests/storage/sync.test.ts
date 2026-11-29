import { LocalCache } from '../../src/storage/cache'
import { MemoryRemote } from '../../src/storage/sync/memoryRemote'
import { SyncEngine } from '../../src/storage/sync/syncEngine'

// Offline-first sync: writes queue locally, go up in order when online, and
// changes from other devices come down.

let n = 0
async function device(remote: MemoryRemote) {
  const cache = await LocalCache.open(`sync-test-${n++}`)
  return { cache, sync: new SyncEngine(cache, remote) }
}

describe('sync engine', () => {
  it('works offline, then sends everything in order when back online', async () => {
    const remote = new MemoryRemote()
    const phone = await device(remote)
    remote.online = false
    await phone.cache.write('runs', { id: 'r1', protocol_snapshot: { name: 'Sorbitol' }, status: 'running', started_at: '2026-11-29T09:00:00Z' })
    await phone.cache.write('run_entries', { id: 'e1', run_id: 'r1', kind: 'step_done', step_id: 's1', recorded_at: '2026-11-29T09:01:00Z' })
    await phone.cache.write('run_entries', { id: 'e2', run_id: 'r1', kind: 'deviation', body: { text: 'spun 6 min' }, recorded_at: '2026-11-29T09:02:00Z' })

    const offline = await phone.sync.sync()
    expect(offline).toMatchObject({ pushed: 0, offline: true })
    expect(phone.sync.status).toMatchObject({ state: 'offline', pending: 3 })
    expect(await phone.cache.get('runs', 'r1')).toMatchObject({ dirty: true })

    remote.online = true
    const online = await phone.sync.sync()
    expect(online).toMatchObject({ pushed: 3, rejected: 0, offline: false })
    expect(phone.sync.status).toMatchObject({ state: 'idle', pending: 0 })
    expect(remote.tables.get('run_entries')!.size).toBe(2)
    expect(await phone.cache.get('runs', 'r1')).toMatchObject({ dirty: false })
  })

  it('a change made on one device reaches the other', async () => {
    const remote = new MemoryRemote()
    const mac = await device(remote)
    const phone = await device(remote)
    await mac.cache.write('tasks', { id: 't1', title: 'Order FBS', done: false })
    await mac.sync.sync()
    const res = await phone.sync.sync()
    expect(res.pulled.map((r) => r.id)).toEqual(['t1'])
    await phone.cache.write('tasks', { id: 't1', title: 'Order FBS', done: true })
    await phone.sync.sync()
    await mac.sync.sync()
    expect((await mac.cache.get('tasks', 't1'))!.data.done).toBe(true)
  })

  it('stops at the first network failure so later writes never overtake earlier ones', async () => {
    const remote = new MemoryRemote()
    const phone = await device(remote)
    await phone.cache.write('runs', { id: 'r1', protocol_snapshot: {}, started_at: 'x', status: 'running' })
    await phone.cache.write('run_entries', { id: 'e1', run_id: 'r1', kind: 'note', recorded_at: 'x' })
    const realUpsert = remote.upsert.bind(remote)
    remote.upsert = async () => {
      throw new (await import('../../src/storage/sync/remote')).RemoteError('timeout', true)
    }
    await phone.sync.sync()
    expect(remote.tables.get('run_entries')).toBeUndefined()
    remote.upsert = realUpsert
    await phone.sync.sync()
    expect(remote.tables.get('run_entries')!.size).toBe(1)
  })

  it('a write the server rejects is set aside and shown, and the rest still syncs', async () => {
    const remote = new MemoryRemote()
    const mac = await device(remote)
    await mac.cache.write('protocol_versions', { id: 'v1', template_id: 't', version_no: 1, name: 'Sync', modules: [], locked: true })
    await mac.sync.sync()
    await mac.cache.write('protocol_versions', { id: 'v1', template_id: 't', version_no: 1, name: 'Edited after lock', modules: [], locked: true })
    await mac.cache.write('tasks', { id: 't1', title: 'still syncs' })
    const res = await mac.sync.sync()
    expect(res).toMatchObject({ pushed: 1, rejected: 1 })
    expect(mac.sync.status.state).toBe('error')
    const failed = await mac.cache.failed()
    expect(failed[0].lastError).toMatch(/locked/)
    await mac.cache.discardFailed(failed[0].seq!)
    await mac.sync.sync()
    expect((await mac.cache.get('protocol_versions', 'v1'))!.data.name).toBe('Sync')
    expect(mac.sync.status.state).toBe('idle')
  })

  it('retrying an append after a lost reply does not duplicate it', async () => {
    const remote = new MemoryRemote()
    const phone = await device(remote)
    await phone.cache.write('runs', { id: 'r1', protocol_snapshot: {}, started_at: 'x', status: 'running' })
    await phone.cache.write('run_entries', { id: 'e1', run_id: 'r1', kind: 'note', recorded_at: 'x' })
    const realInsert = remote.insert.bind(remote)
    let first = true
    remote.insert = async (kind, row) => {
      const saved = await realInsert(kind, row)
      if (first) {
        first = false
        throw new (await import('../../src/storage/sync/remote')).RemoteError('connection reset', true)
      }
      return saved
    }
    await phone.sync.sync()
    await phone.sync.sync()
    expect(remote.tables.get('run_entries')!.size).toBe(1)
    expect(await phone.cache.pendingCount()).toBe(0)
  })

  it('pulls more than one page, even when many rows share a timestamp', async () => {
    const remote = new MemoryRemote()
    const stamp = '2026-11-29T10:00:00.000Z'
    const t = new Map()
    for (let i = 0; i < 1203; i++) {
      const id = `t${String(i).padStart(5, '0')}`
      t.set(id, { id, title: `task ${i}`, updated_at: stamp })
    }
    remote.tables.set('tasks', t)
    const phone = await device(remote)
    await phone.sync.sync()
    expect(await phone.cache.list('tasks')).toHaveLength(1203)
    // A second sync re-reads only the overlap window and changes nothing.
    expect((await phone.sync.sync()).pulled).toEqual([])
  })

  it('calls during a run share one follow-up run, and a write made mid-run is in it', async () => {
    const remote = new MemoryRemote()
    const phone = await device(remote)
    await phone.cache.write('tasks', { id: 't1', title: 'x' })
    const first = phone.sync.sync()
    await phone.cache.write('tasks', { id: 't2', title: 'made during the first run' })
    const [b, c] = [phone.sync.sync(), phone.sync.sync()]
    expect(b).toBe(c)
    const [r1, r2] = await Promise.all([first, b])
    expect(r1.pushed + r2.pushed).toBe(2)
    expect(remote.tables.get('tasks')!.size).toBe(2)
    expect(await phone.cache.pendingCount()).toBe(0)
  })
})
