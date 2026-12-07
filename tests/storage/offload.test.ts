import { LocalCache } from '../../src/storage/cache'
import { FolderStore } from '../../src/storage/folder/folderStore'
import { LEDGER_PATH, planOffload } from '../../src/storage/offload'
import { Storage } from '../../src/storage/storage'
import { MemoryRemote } from '../../src/storage/sync/memoryRemote'
import { FakeDirHandle, FakeDisk, memoryHandleStore } from '../fakes/fakeFs'

// Keeping the cloud small: what leaves it, what never does, and how it comes
// back. A Mac with a folder and a phone without one share one server; the
// clock is moved on to make things old.

const ROOT = 'iCloud/Lab'
const DAY = 86_400_000
let n = 0
let clock = Date.now()
const now = () => clock

async function mac(remote: MemoryRemote, disk = new FakeDisk()) {
  disk.mkdir(ROOT)
  const cache = await LocalCache.open(`offload-mac-${n++}`)
  const folder = new FolderStore(memoryHandleStore(), { supported: true, picker: async () => new FakeDirHandle(disk, ROOT), newId: () => 'lab-1' })
  const storage = new Storage(cache, folder, remote, { now })
  await folder.connect()
  await storage.onFolderConnected()
  return { storage, cache, disk, file: (p: string) => disk.read(`${ROOT}/${p}`) }
}

async function phone(remote: MemoryRemote) {
  const cache = await LocalCache.open(`offload-phone-${n++}`)
  const folder = new FolderStore(memoryHandleStore(), { supported: false, picker: async () => Promise.reject(new Error()) })
  const storage = new Storage(cache, folder, remote, { now })
  await storage.start()
  await storage.syncNow()
  return { storage, cache }
}

const ids = (remote: MemoryRemote, kind: Parameters<MemoryRemote['listIds']>[0]) => [...(remote.tables.get(kind)?.keys() ?? [])].sort()

/** A finished piece of work: project, experiment, a closed run with an entry, a done to-do and a note. */
async function quietProject(storage: Storage, p = 'p1') {
  const at = new Date(clock).toISOString()
  await storage.save('projects', { id: p, code: '0001', name: 'Knock-outs', status: 'active', colour: '#00a9cc', parent_id: null })
  await storage.save('experiments', { id: `${p}-x1`, project_id: p, code: '0001-0000-0001', name: 'Sorbitol sync', status: 'done', planned_date: at.slice(0, 10), results: 'Worked.', settings: {} })
  await storage.save('runs', { id: `${p}-r1`, protocol_version_id: null, experiment_ref: `${p}-x1`, protocol_snapshot: { name: 'Sync' }, status: 'finished', started_at: at, finished_at: at, device: 'Mac' })
  await storage.save('run_entries', { id: `${p}-e1`, run_id: `${p}-r1`, kind: 'note', step_id: null, body: { text: 'fine' }, recorded_at: at })
  await storage.save('tasks', { id: `${p}-t1`, project_id: p, experiment_ref: null, title: 'Write up', due: null, done: true, done_at: at, notes: null })
  await storage.save('notes', { id: `${p}-n1`, project_id: p, experiment_ref: `${p}-x1`, title: 'Gel', body: 'ok', tags: [] })
}

beforeEach(() => {
  clock = Date.now()
})

describe('a project nobody touched for two months', () => {
  it('leaves the cloud with what belongs to it; the folder and the Mac keep everything; the phone says so', async () => {
    const remote = new MemoryRemote()
    const m = await mac(remote)
    await quietProject(m.storage)
    await m.storage.syncNow()
    const p = await phone(remote)
    expect((await p.storage.list('experiments')).length).toBe(1)

    clock += 61 * DAY
    const report = await m.storage.offloadNow()
    expect(report).toMatchObject({ projects: 1, skipped: 0 })

    // The cloud: the project row stays, marked; the rest is gone.
    expect(remote.tables.get('projects')!.get('p1')!.offloaded_at).toBeTruthy()
    for (const kind of ['experiments', 'runs', 'run_entries', 'tasks', 'notes'] as const) expect(ids(remote, kind)).toEqual([])
    // The Mac and its folder: all still there.
    expect((await m.storage.list('experiments')).length).toBe(1)
    expect((await m.storage.list('runs')).length).toBe(1)
    expect(m.file('experiments/p1-x1.json')).toContain('Sorbitol sync')
    expect(m.file('lab-book/runs/p1-r1.json')).toContain('fine')
    expect(JSON.parse(m.file(LEDGER_PATH)!).items['experiments:p1-x1'].project).toBe('p1')

    // The phone drops what went and keeps the project, marked offloaded.
    await p.storage.syncNow()
    expect(await p.storage.list('experiments')).toEqual([])
    expect(await p.storage.list('runs')).toEqual([])
    const proj = await p.storage.get('projects', 'p1')
    expect(proj?.data.offloaded_at).toBeTruthy()
  })

  it('stays when anything in it is part of the day-to-day', async () => {
    const remote = new MemoryRemote()
    const m = await mac(remote)
    await quietProject(m.storage)
    await m.storage.save('tasks', { id: 'open', project_id: 'p1', experiment_ref: null, title: 'Order FBS', due: null, done: false, done_at: null, notes: null })
    await m.storage.syncNow()
    clock += 61 * DAY
    expect((await m.storage.offloadNow())?.projects).toBe(0)
    expect(ids(remote, 'experiments')).toEqual(['p1-x1'])
  })

  it('stays while it is less than two months old', async () => {
    const remote = new MemoryRemote()
    const m = await mac(remote)
    await quietProject(m.storage)
    await m.storage.syncNow()
    clock += 59 * DAY
    expect((await m.storage.offloadNow())?.projects).toBe(0)
  })

  it('stays when the folder does not hold the same version', async () => {
    const remote = new MemoryRemote()
    const m = await mac(remote)
    await quietProject(m.storage)
    await m.storage.syncNow()
    m.disk.remove(`${ROOT}/notes/p1-n1.json`)
    // The file is gone from the folder, but the import that would notice runs in syncNow; offload checks on its own.
    clock += 61 * DAY
    const report = await m.storage.offloadNow()
    expect(report).toMatchObject({ projects: 0, skipped: 1 })
    expect(ids(remote, 'experiments')).toEqual(['p1-x1'])
  })

  it('comes back, whole, when something in it is edited on the Mac', async () => {
    const remote = new MemoryRemote()
    const m = await mac(remote)
    await quietProject(m.storage)
    await m.storage.syncNow()
    clock += 61 * DAY
    await m.storage.offloadNow()
    const p = await phone(remote)
    expect(await p.storage.list('experiments')).toEqual([])

    const x = (await m.storage.get('experiments', 'p1-x1'))!
    await m.storage.save('experiments', { ...x.data, results: 'Worked, and repeated.' })
    await m.storage.syncNow()

    expect(remote.tables.get('projects')!.get('p1')!.offloaded_at).toBeNull()
    for (const kind of ['experiments', 'runs', 'run_entries', 'tasks', 'notes'] as const) expect(ids(remote, kind).length).toBe(1)
    expect(JSON.parse(m.file(LEDGER_PATH)!).items).toEqual({})
    await p.storage.syncNow()
    expect((await p.storage.list('experiments')).map((r) => r.data.results)).toEqual(['Worked, and repeated.'])
    expect((await p.storage.get('projects', 'p1'))?.data.offloaded_at).toBeNull()
  })

  it('comes back when the phone adds a to-do to it', async () => {
    const remote = new MemoryRemote()
    const m = await mac(remote)
    await quietProject(m.storage)
    await m.storage.syncNow()
    clock += 61 * DAY
    await m.storage.offloadNow()
    const p = await phone(remote)
    await p.storage.save('tasks', { id: 'phone-t', project_id: 'p1', experiment_ref: null, title: 'Thaw a vial', due: null, done: false, done_at: null, notes: null })
    await p.storage.syncNow()
    await m.storage.syncNow() // pulls the to-do
    await m.storage.syncNow() // sees it, and brings the project back
    expect(ids(remote, 'experiments')).toEqual(['p1-x1'])
    expect(remote.tables.get('projects')!.get('p1')!.offloaded_at).toBeNull()
  })

  it('comes back from "Bring back to phone", and an edit to the project itself brings it back too', async () => {
    const remote = new MemoryRemote()
    const m = await mac(remote)
    await quietProject(m.storage)
    await m.storage.syncNow()
    clock += 61 * DAY
    await m.storage.offloadNow()
    await m.storage.bringBack('p1')
    await m.storage.syncNow()
    expect(ids(remote, 'runs')).toEqual(['p1-r1'])

    clock += 61 * DAY
    await m.storage.offloadNow()
    expect(ids(remote, 'runs')).toEqual([])
    const proj = (await m.storage.get('projects', 'p1'))!
    await m.storage.save('projects', { ...proj.data, name: 'Knock-outs (round 2)' })
    await m.storage.syncNow()
    expect(ids(remote, 'runs')).toEqual(['p1-r1'])
    expect(remote.tables.get('projects')!.get('p1')!.offloaded_at).toBeNull()
  })

  it('a fresh start on the Mac reads offloaded files back in without sending them again', async () => {
    const remote = new MemoryRemote()
    const m = await mac(remote)
    await quietProject(m.storage)
    await m.storage.syncNow()
    clock += 61 * DAY
    await m.storage.offloadNow()

    // Same folder, empty cache (signed out and in again).
    const again = await mac(remote, m.disk)
    expect((await again.storage.list('experiments')).length).toBe(1)
    expect((await again.storage.list('runs')).length).toBe(0) // runs are not authored files…
    await again.storage.syncNow()
    expect((await again.storage.list('runs')).length).toBe(1) // …they are read back from the lab book
    expect((await again.storage.list('run_entries')).length).toBe(1)
    expect(ids(remote, 'experiments')).toEqual([])
    expect(ids(remote, 'runs')).toEqual([])
  })
})

describe('other quiet things', () => {
  it('a to-do done two months ago leaves on its own, even in a busy project, and comes back when edited', async () => {
    const remote = new MemoryRemote()
    const m = await mac(remote)
    await m.storage.save('projects', { id: 'p2', code: '0002', name: 'Busy', status: 'active', colour: '#000000', parent_id: null })
    const at = new Date(clock).toISOString()
    await m.storage.save('tasks', { id: 'old', project_id: 'p2', experiment_ref: null, title: 'Done long ago', due: null, done: true, done_at: at, notes: null })
    await m.storage.save('tasks', { id: 'open', project_id: 'p2', experiment_ref: null, title: 'Still to do', due: null, done: false, done_at: null, notes: null })
    await m.storage.syncNow()
    clock += 61 * DAY
    expect(await m.storage.offloadNow()).toMatchObject({ projects: 0, items: 1 })
    expect(ids(remote, 'tasks')).toEqual(['open'])

    const t = (await m.storage.get('tasks', 'old'))!
    await m.storage.save('tasks', { ...t.data, done: false, done_at: null })
    await m.storage.syncNow()
    expect(ids(remote, 'tasks')).toEqual(['old', 'open'])
  })

  it('a past calendar entry leaves; a repeating one and an upcoming one stay', async () => {
    const remote = new MemoryRemote()
    const m = await mac(remote)
    const day = new Date(clock).toISOString().slice(0, 10)
    const ev = (id: string, d: string, rrule: string | null = null) => ({ id, project_id: null, experiment_ref: null, kind: 'event', title: id, day: d, time: null, minutes: null, rrule, exdates: [], notes: null })
    await m.storage.save('calendar_events', ev('past', day))
    await m.storage.save('calendar_events', ev('weekly', day, 'FREQ=WEEKLY'))
    await m.storage.save('calendar_events', ev('soon', new Date(clock + 70 * DAY).toISOString().slice(0, 10)))
    await m.storage.syncNow()
    clock += 61 * DAY
    await m.storage.offloadNow()
    expect(ids(remote, 'calendar_events')).toEqual(['soon', 'weekly'])
  })

  it('an ended culture leaves with its log; a live one never does', async () => {
    const remote = new MemoryRemote()
    const m = await mac(remote)
    const at = new Date(clock).toISOString()
    await m.storage.save('culture_lines', { id: 'ended', name: '3D7', status: 'ended', ended_on: at.slice(0, 10) })
    await m.storage.save('culture_log', { id: 'l1', line_id: 'ended', at, kind: 'count', parasitaemia: 2 })
    await m.storage.save('culture_lines', { id: 'live', name: 'NF54', status: 'active' })
    await m.storage.syncNow()
    clock += 61 * DAY
    await m.storage.offloadNow()
    expect(ids(remote, 'culture_lines')).toEqual(['live'])
    expect(ids(remote, 'culture_log')).toEqual([])
  })
})

describe('the planner', () => {
  it('never offloads a project with a run still going', () => {
    const rec = (kind: string, id: string, data: Record<string, unknown>) => ({ kind, id, data: { id, ...data }, serverUpdatedAt: '2026-01-01T00:00:00Z', deleted: false, dirty: false }) as never
    const plan = planOffload(
      {
        projects: [rec('projects', 'p', {})],
        experiments: [rec('experiments', 'x', { project_id: 'p', status: 'running' })],
        runs: [rec('runs', 'r', { experiment_ref: 'x', status: 'running', started_at: '2026-01-01T00:00:00Z' })],
      },
      { version: 1, items: {} },
      Date.parse('2026-12-01T00:00:00Z'),
    )
    expect(plan.projects).toEqual([])
  })
})
