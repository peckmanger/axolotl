import { demoRecords } from '../../src/demo/data'
import { seedDemo } from '../../src/demo/seed'
import { LocalCache } from '../../src/storage/cache'
import { FolderStore } from '../../src/storage/folder/folderStore'
import { MemoryDir, memoryHandleStore } from '../../src/storage/folder/memoryDir'
import { KINDS } from '../../src/storage/kinds'
import { DemoReadOnlyError, Storage } from '../../src/storage/storage'
import { MemoryRemote } from '../../src/storage/sync/memoryRemote'
import { toExperiment, toProject } from '../../src/domain/projects'
import { toVersion } from '../../src/domain/protocols'
import { toMarks } from '../../src/domain/paperMarks'
import { toPaper } from '../../src/domain/papers'
import { toPlasmid } from '../../src/domain/plasmids'
import { today } from '../../src/domain/calendar'

// V2.7.0: the demo site. A lab's worth of made-up data, nothing saved.

const NOW = new Date('2026-12-19T11:00:00Z')
let n = 0

async function demo() {
  const cache = await LocalCache.open(`demo-site-${n++}`)
  const dir = new MemoryDir('Axolotl demo')
  const folder = new FolderStore(memoryHandleStore(), { supported: true, picker: async () => dir })
  await folder.connect()
  const storage = new Storage(cache, folder, new MemoryRemote())
  await seedDemo(storage, NOW)
  return { storage, cache }
}

describe('demo data', () => {
  it('reads as a real lab, with every kind it claims and no stray references', () => {
    const records = demoRecords(NOW)
    const byKind = (k: string) => records.filter((r) => r.kind === k).map((r) => r.row)
    for (const kind of ['projects', 'experiments', 'protocol_versions', 'runs', 'run_entries', 'calendar_events', 'tasks', 'notes', 'culture_lines', 'culture_log', 'plasmids', 'primers', 'reagents', 'reagent_lots'])
      expect(byKind(kind).length, kind).toBeGreaterThan(0)
    // Every id is used once and every kind is a kind the app knows.
    expect(new Set(records.map((r) => `${r.kind}/${r.row.id}`)).size).toBe(records.length)
    for (const r of records) expect(KINDS).toContain(r.kind)

    const ids = new Set(records.map((r) => String(r.row.id)))
    const refs: [string, string][] = []
    for (const { row } of records)
      for (const key of ['project_id', 'parent_id', 'experiment_ref', 'line_id', 'reagent_id', 'run_id'])
        if (typeof row[key] === 'string') refs.push([key, row[key] as string])
    for (const [key, ref] of refs) expect(ids.has(ref), `${key} → ${ref}`).toBe(true)
  })

  it('parses into the app’s own types and sits around the day it is opened', () => {
    const records = demoRecords(NOW)
    const row = (kind: string, i = 0) => records.filter((r) => r.kind === kind)[i].row
    expect(toProject(row('projects')).name).toMatch(/Artemisinin/)
    const experiments = records.filter((r) => r.kind === 'experiments').map((r) => toExperiment(r.row))
    const day = today(NOW)
    expect(experiments.some((e) => e.planned_date! < day && e.status === 'done')).toBe(true)
    expect(experiments.some((e) => e.planned_date! > day && e.status === 'planned')).toBe(true)
    expect(experiments.some((e) => e.status === 'running')).toBe(true)
    const protocol = toVersion(row('protocol_versions'))
    expect(protocol.locked).toBe(true)
    expect(protocol.modules.length).toBeGreaterThan(5)
    const plasmid = toPlasmid(row('plasmids'))
    expect(plasmid.sequence).toHaveLength(plasmid.length!)
    expect(plasmid.features.every((f) => f.end <= plasmid.length!)).toBe(true)
  })
})

describe('the demo papers', () => {
  it('have one PDF to open, with annotations on it', () => {
    const records = demoRecords(NOW)
    const papers = records.filter((r) => r.kind === 'papers').map((r) => toPaper(r.row))
    const withPdf = papers.filter((p) => p.file)
    expect(withPdf).toHaveLength(1)
    const marks = records.filter((r) => r.kind === 'paper_marks')
    expect(marks.map((r) => r.row.id)).toEqual([withPdf[0].id])
    expect(toMarks(marks[0].row).length).toBeGreaterThan(2)
  })
})

describe('the demo site', () => {
  it('fills the cache once and refuses every change', async () => {
    const { storage, cache } = await demo()
    expect((await cache.list('projects')).length).toBeGreaterThan(2)
    // Nothing waits to be sent: none of it is the visitor's own work.
    expect(await cache.pending()).toHaveLength(0)

    await expect(storage.save('tasks', { id: 'new', title: 'Try to add a to-do' })).rejects.toBeInstanceOf(DemoReadOnlyError)
    await expect(storage.purge('projects', ['demo-project-1'])).rejects.toBeInstanceOf(DemoReadOnlyError)
    expect(await cache.get('projects', 'demo-project-1')).toBeTruthy()
  })
})
