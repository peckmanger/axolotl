import { beforeEach, describe, expect, it } from 'vitest'
import { copyId, copyOf } from '../../src/domain/sharing'
import { toExperiment, toProject } from '../../src/domain/projects'
import { groupTemplates, toVersion, versionRow } from '../../src/domain/protocols'
import { LocalCache } from '../../src/storage/cache'
import { FolderStore } from '../../src/storage/folder/folderStore'
import type { Kind, Row } from '../../src/storage/kinds'
import { Storage } from '../../src/storage/storage'
import { freshDb, USER_A, USER_B, type Db } from '../db/pg'
import { FakeDirHandle, FakeDisk, memoryHandleStore } from '../fakes/fakeFs'
import { PgliteRemote } from '../fakes/pgliteRemote'

// Sharing between two computers with a folder each, and a stranger's, through
// real Postgres: share, change, go offline, stop.

const USER_C = '00000000-0000-4000-8000-00000000000c'
const LAB = '10000000-0000-4000-8000-000000000001'
let db: Db
let n = 0
let clock = Date.now()
const id = () => crypto.randomUUID()

async function computer(user: string) {
  const disk = new FakeDisk()
  disk.mkdir('Lab')
  const cache = await LocalCache.open(`share-${n++}`)
  const folder = new FolderStore(memoryHandleStore(), { supported: true, picker: async () => new FakeDirHandle(disk, 'Lab') })
  const remote = new PgliteRemote(db, user)
  const s = new Storage(cache, folder, remote, { now: () => clock })
  await folder.connect()
  const names = async (kind: Kind, opts = { shared: true }) => (await cache.list(kind, opts)).map((r) => String(r.data.name ?? r.data.title)).sort()
  return { s, cache, disk, remote, names, inFolder: (x: string) => disk.files().some((f) => f.includes(x)) }
}
type Computer = Awaited<ReturnType<typeof computer>>
let a: Computer
let b: Computer
let c: Computer

const project = async (m: Computer, name: string, code: string, parent: string | null = null) => {
  const row = { id: id(), parent_id: parent, code, name, status: 'active', colour: '#00a9cc', due_date: null, notes: null, deleted_at: null }
  await m.s.save('projects', row)
  return row
}
const experiment = async (m: Computer, name: string, project_id: string, code: string, protocol: string | null = null): Promise<Row> => {
  const row = { id: id(), project_id, code, name, status: 'planned', planned_date: null, protocol_template_id: protocol, notes: null, results: '', settings: protocol ? { protocols: [{ templateId: protocol }] } : {}, deleted_at: null }
  await m.s.save('experiments', row)
  return row
}
const protocol = async (m: Computer, name: string, modules: unknown[] = []) => {
  const row = { id: id(), template_id: id(), version_no: 1, name, folder: 'Cloning', tags: [], modules, schema_version: 1, locked: true, deleted_at: null }
  await m.s.save('protocol_versions', row)
  return row
}
const get = async (m: Computer, kind: Kind, x: string) => (await m.cache.get(kind, x))!
/** A offers, B accepts, and both devices know. */
async function together(kind: 'project' | 'experiment' | 'protocol' | 'calendar', item: string | null) {
  await a.s.syncNow()
  expect(await a.s.shares!.send([USER_B], kind, item, 'Title', 'collaborate')).toBe(1)
  await b.s.syncNow()
  const offer = (await b.s.shares!.state())!.with_me.find((x) => x.state === 'pending')!
  await b.s.shares!.answer(offer.id, true)
  await b.s.syncNow()
  return offer.id
}

beforeEach(async () => {
  clock = Date.now()
  db = await freshDb()
  await db.exec(`insert into auth.users (id, email) values ('${USER_C}', 'c@x.org')`)
  ;[a, b, c] = [await computer(USER_A), await computer(USER_B), await computer(USER_C)]
})

describe('working on the same thing', () => {
  it('brings a project with everything in it, next to your own and never into your folder', async () => {
    const p = await project(a, 'Knock-outs', '0001')
    await project(a, 'Private', '0002')
    const pcr = await protocol(a, 'PCR')
    const x = await experiment(a, 'First', p.id, '0001-0000-0001', pcr.template_id)
    await project(b, 'Mine', '0001')
    await together('project', p.id)
    expect(await b.names('projects')).toEqual(['Knock-outs', 'Mine'])
    expect(await b.names('projects', { shared: false })).toEqual(['Mine'])
    expect(await b.names('experiments')).toEqual(['First'])
    expect(await b.names('protocol_versions')).toEqual(['PCR'])
    await b.s.onFolderConnected()
    for (const r of [p, x, pcr]) expect(b.inFolder(r.id)).toBe(false)
    await c.s.syncNow()
    expect(await c.names('projects')).toEqual([])
  })

  it('carries a change both ways, into the owner\'s folder, and says who made it', async () => {
    const p = await project(a, 'P', '0001')
    const x = await experiment(a, 'Old', p.id, '0001-0000-0001')
    await together('project', p.id)
    // The number is the owner's, whatever B's screen calls it.
    await b.s.save('experiments', { ...x, name: 'New', code: 'C1-0000-0001' })
    expect(await b.s.syncNow()).toMatchObject({ rejected: 0 })
    await a.s.syncNow()
    expect((await get(a, 'experiments', x.id)).data).toMatchObject({ name: 'New', code: '0001-0000-0001' })
    expect((await get(a, 'experiments', x.id)).changedBy).toBe(USER_B)
    expect(a.disk.files().some((f) => f.includes(x.id) && a.disk.read(f)!.includes('New'))).toBe(true)
    await a.s.save('experiments', { ...x, name: 'Newer' })
    await a.s.syncNow()
    await b.s.syncNow()
    expect((await get(b, 'experiments', x.id)).data.name).toBe('Newer')
    expect((await get(b, 'experiments', x.id)).changedBy).toBeUndefined()
  })

  it('puts an experiment B makes there into A\'s project and numbering', async () => {
    const p = await project(a, 'P', '0001')
    await experiment(a, 'One', p.id, '0001-0000-0001')
    await together('project', p.id)
    const x = await experiment(b, 'Two', p.id, 'C1-0000-0002')
    expect(b.inFolder(x.id)).toBe(false)
    expect(await b.s.syncNow()).toMatchObject({ rejected: 0 })
    expect(await b.names('experiments')).toEqual(['One', 'Two'])
    await a.s.syncNow()
    const got = await get(a, 'experiments', x.id)
    expect(got).toMatchObject({ addedBy: USER_B, data: { code: '0001-0000-0002' } })
    expect(got.owner).toBeUndefined()
    expect(a.inFolder(x.id)).toBe(true)
  })

  it('refuses here what the server would refuse', async () => {
    const p = await project(a, 'P', '0001')
    const pcr = await protocol(a, 'PCR')
    const x = await experiment(a, 'X', p.id, '0001-0000-0001', pcr.template_id)
    await together('experiment', x.id)
    await expect(b.s.save('protocol_versions', { ...pcr, id: id(), version_no: 2, locked: false })).rejects.toThrow(/to read/)
    await expect(b.s.save('experiments', { ...x, deleted_at: new Date().toISOString() })).rejects.toThrow(/can remove/)
    await expect(b.s.save('experiments', { ...x, signed_at: new Date().toISOString() })).rejects.toThrow(/can sign/)
    await expect(b.s.save('runs', { id: id(), experiment_ref: x.id, protocol_version_id: pcr.id, protocol_snapshot: {}, status: 'running', started_at: new Date().toISOString() })).rejects.toThrow(/can start or finish a run/)
    await expect(b.s.purge('experiments', [x.id])).rejects.toThrow(/owner/)
  })

  it('works offline, and lets go when the share stops', async () => {
    const pcr = await protocol(a, 'PCR')
    const share = await together('protocol', pcr.template_id)
    b.remote.online = false
    await b.s.save('protocol_versions', { ...pcr, id: id(), version_no: 2, name: 'PCR, longer', locked: false })
    await b.s.syncNow()
    expect(await b.names('protocol_versions')).toEqual(['PCR', 'PCR, longer'])
    b.remote.online = true
    await b.s.syncNow()
    await a.s.syncNow()
    expect(await a.names('protocol_versions')).toEqual(['PCR', 'PCR, longer'])

    await a.s.shares!.stop(share)
    await b.s.save('protocol_versions', { ...pcr, id: id(), version_no: 3, name: 'Too late', locked: false })
    await b.s.syncNow()
    await b.s.syncNow()
    expect(await b.names('protocol_versions')).not.toContain('PCR')
    await a.s.syncNow()
    expect(await a.names('protocol_versions')).toEqual(['PCR', 'PCR, longer'])
  })

  it('shares a calendar to look at', async () => {
    const e = { id: id(), title: 'Imaging', kind: 'event', starts_at: new Date().toISOString(), all_day: false, exdates: [] }
    await a.s.save('calendar_events', e)
    const share = await together('calendar', null)
    expect(await b.names('calendar_events')).toEqual(['Imaging'])
    expect(await b.names('calendar_events', { shared: false })).toEqual([])
    await expect(b.s.save('calendar_events', { ...e, title: 'x' })).rejects.toThrow(/to read/)
    await b.s.shares!.stop(share)
    expect(await b.names('calendar_events')).toEqual([])
  })

  it('keeps the two ways apart when something is in the lab library as well', async () => {
    await db.exec(`insert into labs (id, name) values ('${LAB}', 'Lab'); insert into lab_members (user_id, lab_id) values ('${USER_A}', '${LAB}'), ('${USER_B}', '${LAB}')`)
    const pcr = await protocol(a, 'PCR')
    const share = await together('protocol', pcr.template_id)
    await a.s.lab!.share('protocol_versions', [pcr.template_id], true)
    await b.s.syncNow()
    expect(await get(b, 'protocol_versions', pcr.id)).toMatchObject({ shared: true, lab: LAB })
    await b.s.shares!.stop(share)
    expect(await get(b, 'protocol_versions', pcr.id)).toMatchObject({ lab: LAB })
    expect((await get(b, 'protocol_versions', pcr.id)).shared).toBeUndefined()
    await a.s.lab!.share('protocol_versions', [pcr.template_id], false)
    await b.s.syncNow()
    expect(await b.cache.get('protocol_versions', pcr.id)).toBeUndefined()
  })

  it('is not taken out of the cloud while somebody works on it', async () => {
    const p = await project(a, 'Shared', '0001')
    const sub = await project(a, 'Sub', '0001-0001', p.id)
    const q = await project(a, 'Quiet', '0002')
    await together('project', p.id)
    clock += 100 * 86_400_000
    await a.s.offloadNow()
    const out = async (x: string) => !!(await get(a, 'projects', x)).data.offloaded_at
    expect([await out(p.id), await out(sub.id), await out(q.id)]).toEqual([false, false, true])
  })
})

describe('a copy', () => {
  const sourceOf = async (m: Computer) => {
    const rows = async (kind: Kind) => (await m.cache.list(kind)).map((r) => r.data)
    return {
      projects: (await rows('projects')).map(toProject),
      experiments: (await rows('experiments')).map(toExperiment),
      templates: groupTemplates((await rows('protocol_versions')).map(toVersion)),
      rows: { projects: await rows('projects'), experiments: await rows('experiments'), plasmids: await rows('plasmids'), primers: await rows('primers') },
    }
  }
  async function send(kind: 'project' | 'experiment' | 'protocol', item: string, into: string | null = null) {
    await a.s.syncNow()
    const src = await sourceOf(a)
    const v = kind === 'protocol' ? src.templates.find((t) => t.templateId === item)!.latest : undefined
    await a.s.shares!.send([USER_B], kind, item, 'Title', 'copy', copyOf(kind, item, src, versionRow, v))
    await b.s.syncNow()
    const offer = (await b.s.shares!.state())!.with_me[0]
    await b.s.shares!.answer(offer.id, true, into)
    await b.s.syncNow()
    return offer.id
  }

  it('is yours: your ids, your numbers, your folder, and the DNA it points at', async () => {
    const plasmid = id()
    await a.s.save('plasmids', { id: plasmid, name: 'pL6', sequence: 'ACGTTT', circular: true })
    await a.s.save('plasmids', { id: id(), name: 'pOther', sequence: 'GGGG', circular: true })
    const pcr = await protocol(a, 'PCR', [{ id: 'm', type: 'sequence', plasmidId: plasmid, name: 'pL6', circular: true, view: 'map' }])
    const p = await project(a, 'Knock-outs', '0004')
    const sub = await project(a, 'Lines', '0004-0001', p.id)
    await experiment(a, 'First', sub.id, '0004-0001-0001', pcr.template_id)
    await project(b, 'Mine', '0001')
    const share = await send('project', p.id)

    expect(await b.names('projects', { shared: false })).toEqual(['Knock-outs', 'Lines', 'Mine'])
    const mine = (await b.cache.list('projects')).map((r) => [r.data.name, r.data.code])
    expect(mine).toContainEqual(['Knock-outs', '0002'])
    expect(mine).toContainEqual(['Lines', '0002-0001'])
    const [x] = await b.cache.list('experiments')
    expect(x.data).toMatchObject({ code: '0002-0001-0001', protocol_template_id: await copyId(share, pcr.template_id) })
    expect(await b.names('plasmids', { shared: false })).toEqual(['pL6'])
    const [v] = await b.cache.list('protocol_versions')
    expect((v.data.modules as { plasmidId: string }[])[0].plasmidId).toBe((await b.cache.list('plasmids'))[0].id)
    expect(b.inFolder(x.id)).toBe(true)

    // It is B's alone from here on, and it is made once.
    await b.s.save('experiments', { ...x.data, name: 'Changed' })
    await b.s.syncNow()
    await a.s.syncNow()
    expect(await a.names('experiments')).toEqual(['First'])
    expect(await b.names('experiments')).toEqual(['Changed'])
    expect(await b.s.shares!.copyPath((await b.s.shares!.state())!.with_me[0])).toBe(`/projects/${await copyId(share, p.id)}`)
  })

  it('uses the plasmid you have already, and files an experiment where you said', async () => {
    const theirs = id()
    const mine = id()
    await a.s.save('plasmids', { id: theirs, name: 'pL6', sequence: 'ACGTTT', circular: true })
    await b.s.save('plasmids', { id: mine, name: 'my pL6', sequence: 'GTTTAC', circular: true })
    const pcr = await protocol(a, 'PCR', [{ id: 'm', type: 'sequence', plasmidId: theirs, name: 'pL6', circular: true, view: 'map' }])
    const x = await experiment(a, 'First', (await project(a, 'P', '0001')).id, '0001-0000-0001', pcr.template_id)
    const home = await project(b, 'Home', '0001')
    await b.s.syncNow()
    await send('experiment', x.id, home.id)
    expect(await b.names('plasmids', { shared: false })).toEqual(['my pL6'])
    expect((await b.cache.list('protocol_versions'))[0].data.modules).toMatchObject([{ plasmidId: mine }])
    expect((await b.cache.list('experiments'))[0].data).toMatchObject({ project_id: home.id, code: '0001-0000-0001' })
  })

  it('makes a project for an experiment that has nowhere to go', async () => {
    const x = await experiment(a, 'First', (await project(a, 'P', '0001')).id, '0001-0000-0001')
    await send('experiment', x.id)
    expect((await b.cache.list('projects'))[0].data.name).toMatch(/^From /)
    expect((await b.cache.list('experiments'))[0].data.code).toBe('0001-0000-0001')
  })
})
