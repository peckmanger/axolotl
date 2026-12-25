import { LocalCache } from '../../src/storage/cache'

let n = 0
const open = () => LocalCache.open(`cache-test-${n++}`)

describe('IndexedDB cache', () => {
  it('a write saves the record and queues it, and survives reopening', async () => {
    const name = `cache-test-${n++}`
    const cache = await LocalCache.open(name)
    await cache.write('tasks', { id: 't1', title: 'Order FBS', owner: 'x', updated_at: 'y' })
    cache.close()
    const again = await LocalCache.open(name)
    const rec = await again.get('tasks', 't1')
    expect(rec).toMatchObject({ dirty: true, data: { id: 't1', title: 'Order FBS' } })
    expect(rec!.data).not.toHaveProperty('owner') // server columns are never sent up
    expect((await again.pending()).map((p) => [p.kind, p.op])).toEqual([['tasks', 'upsert']])
  })

  it('coalesces repeated edits of one row into one queued upsert', async () => {
    const cache = await open()
    await cache.write('tasks', { id: 't1', title: 'a' })
    await cache.write('tasks', { id: 't1', title: 'b' })
    await cache.write('tasks', { id: 't1', title: 'c' })
    const pending = await cache.pending()
    expect(pending).toHaveLength(1)
    expect(pending[0].row.title).toBe('c')
  })

  it('tells of many writes of one kind once, and of other kinds as always', async () => {
    const cache = await open()
    const heard: string[] = []
    cache.subscribe((kinds) => heard.push([...kinds].join()))
    await cache.together('tasks', async () => {
      for (const id of ['a', 'b', 'c']) await cache.write('tasks', { id, title: id })
      await cache.write('projects', { id: 'p', title: 'p' })
      expect(heard).toEqual(['projects'])
    })
    expect(heard).toEqual(['projects', 'tasks'])
    // Told also when the work broke off half way: some of it is saved.
    await expect(cache.together('tasks', async () => {
      await cache.write('tasks', { id: 'd', title: 'd' })
      throw new Error('stopped')
    })).rejects.toThrow('stopped')
    expect(heard).toHaveLength(3)
    await cache.together('tasks', async () => undefined)
    expect(heard).toHaveLength(3)
  })

  it('run entries are append-only locally too', async () => {
    const cache = await open()
    await cache.write('run_entries', { id: 'e1', run_id: 'r1', kind: 'note' })
    await expect(cache.write('run_entries', { id: 'e1', run_id: 'r1', kind: 'note' })).rejects.toThrow(/append-only/)
    expect(await cache.pending()).toHaveLength(1)
  })

  it('deleting is a soft delete that is synced', async () => {
    const cache = await open()
    await cache.write('tasks', { id: 't1', title: 'a' })
    await cache.remove('tasks', 't1')
    expect(await cache.list('tasks')).toEqual([])
    expect((await cache.list('tasks', { includeDeleted: true }))[0].deleted).toBe(true)
    expect((await cache.pending())[0].row.deleted_at).toBeTruthy()
  })

  it('server rows never overwrite a change still waiting to go up', async () => {
    const cache = await open()
    await cache.write('tasks', { id: 't1', title: 'mine' })
    const changed = await cache.applyRemote('tasks', [{ id: 't1', title: 'theirs', updated_at: '2026-11-29T10:00:00Z' }])
    expect(changed).toEqual([])
    expect((await cache.get('tasks', 't1'))!.data.title).toBe('mine')
  })

  it('older server rows are ignored, newer ones applied', async () => {
    const cache = await open()
    await cache.applyRemote('tasks', [{ id: 't1', title: 'v2', updated_at: '2026-11-29T10:00:02Z' }])
    expect(await cache.applyRemote('tasks', [{ id: 't1', title: 'v1', updated_at: '2026-11-29T10:00:01Z' }])).toEqual([])
    expect(await cache.applyRemote('tasks', [{ id: 't1', title: 'v3', updated_at: '2026-11-29T10:00:03Z' }])).toHaveLength(1)
    expect((await cache.get('tasks', 't1'))!.data.title).toBe('v3')
  })

  it('sign-out wipes data but keeps the remembered folder', async () => {
    const cache = await open()
    await cache.write('tasks', { id: 't1', title: 'a' })
    await cache.setMeta('folder', { folderId: 'f' })
    await cache.setMeta('cursor:tasks', 'x')
    await cache.clearAll(['folder'])
    expect(await cache.list('tasks')).toEqual([])
    expect(await cache.pendingCount()).toBe(0)
    expect(await cache.getMeta('folder')).toEqual({ folderId: 'f' })
    expect(await cache.getMeta('cursor:tasks')).toBeUndefined()
  })
})
