import { beforeEach, describe, expect, it } from 'vitest'
import { versionRow, toVersion } from '../../src/domain/protocols'
import { closeRun, newEntry, newRun, replay, toEntry, toRun, type Run } from '../../src/domain/runs'
import { LocalCache } from '../../src/storage/cache'
import { FolderStore } from '../../src/storage/folder/folderStore'
import type { Row } from '../../src/storage/kinds'
import { Storage } from '../../src/storage/storage'
import { freshDb, USER_A, USER_B, type Db } from '../db/pg'
import { FakeDirHandle, FakeDisk, memoryHandleStore } from '../fakes/fakeFs'
import { PgliteRemote } from '../fakes/pgliteRemote'

// Working together between two computers with a folder each, through real
// Postgres: one run, a witness, and handing everything over.

const USER_C = '00000000-0000-4000-8000-00000000000c'
let db: Db
let n = 0
const id = () => crypto.randomUUID()

async function computer(user: string) {
  const disk = new FakeDisk()
  disk.mkdir('Lab')
  const cache = await LocalCache.open(`together-${n++}`)
  const folder = new FolderStore(memoryHandleStore(), { supported: true, picker: async () => new FakeDirHandle(disk, 'Lab') })
  const s = new Storage(cache, folder, new PgliteRemote(db, user))
  await folder.connect()
  return { s, cache, disk, inFolder: (x: string) => disk.files().some((f) => f.includes(x) || disk.read(f)!.includes(x)) }
}
type Computer = Awaited<ReturnType<typeof computer>>
let a: Computer
let b: Computer
let run: Run
let [P, X] = ['', '']

const entries = async (m: Computer) => (await m.cache.list('run_entries', { shared: true })).map((r) => toEntry(r.data)).filter((e) => e.run_id === run.id)
const log = (m: Computer, kind: 'step_done' | 'note', body = {}) => {
  const e = newEntry(run, kind, 'a', body)
  return m.s.save('run_entries', e as unknown as Row).then(() => e)
}

beforeEach(async () => {
  db = await freshDb()
  await db.exec(`insert into auth.users (id, email) values ('${USER_C}', 'c@x.org'); insert into admins (user_id) values ('${USER_C}');
    update profiles set display_name = 'Mira' where id = '${USER_A}'; update profiles set display_name = 'Lena' where id = '${USER_B}'`)
  ;[a, b] = [await computer(USER_A), await computer(USER_B)]
  ;[P, X] = [id(), id()]
  const v = toVersion({ id: id(), template_id: id(), version_no: 1, name: 'PCR', folder: null, tags: [], modules: [{ id: 'a', type: 'text', body: 'Pick' }], schema_version: 1, locked: true, deleted_at: null })
  await a.s.save('protocol_versions', versionRow(v) as unknown as Row)
  await a.s.save('projects', { id: P, parent_id: null, code: '0001', name: 'Knock-outs', status: 'active', colour: '#00a9cc' })
  await a.s.save('experiments', { id: X, project_id: P, code: '0001-0000-0001', name: 'First', status: 'planned', planned_date: null, protocol_template_id: v.template_id, notes: null, results: '', settings: {} })
  run = newRun(v, X)
  await a.s.save('runs', run as unknown as Row)
  await a.s.syncNow()
  await a.s.shares!.send([USER_B], 'experiment', X, 'First', 'collaborate')
  await b.s.syncNow()
  await b.s.shares!.answer((await b.s.shares!.state())!.with_me[0].id, true)
  await b.s.syncNow()
})

describe('one run, two people', () => {
  it('has what both did, with the name of who did it, in the owner\'s folder only', async () => {
    const mine = await log(a, 'note', { text: 'Mine' })
    const tick = await log(b, 'step_done')
    expect(await b.s.syncNow()).toMatchObject({ rejected: 0 })
    await a.s.syncNow()
    await b.s.syncNow()
    for (const m of [a, b]) {
      const s = replay(await entries(m))
      expect(s.doneBy.a.body).toMatchObject({ by: USER_B, by_name: 'Lena' })
      expect(s.notes[0].body.by).toBeUndefined()
    }
    await a.s.onFolderConnected()
    await b.s.onFolderConnected()
    expect(a.inFolder(tick.id)).toBe(true)
    for (const x of [tick.id, mine.id, run.id]) expect(b.inFolder(x)).toBe(false)
  })

  it('keeps what was written without a connection, also when the run was finished meanwhile', async () => {
    const note = await log(b, 'note', { text: 'In the cold room' })
    await new Promise((r) => setTimeout(r, 5))
    await a.s.save('runs', closeRun(run, 'finished') as unknown as Row)
    await a.s.syncNow()
    expect(await b.s.syncNow()).toMatchObject({ rejected: 0 })
    await a.s.syncNow()
    expect((await entries(a)).map((e) => e.id)).toEqual([note.id])
    // Once this device knows, it says so before anything is written.
    await expect(log(b, 'note')).rejects.toThrow('Mira has closed this run.')
  })

  it('leaves starting and finishing to the owner, and ends with the share', async () => {
    await expect(b.s.save('runs', closeRun(run, 'finished') as unknown as Row)).rejects.toThrow(/Only Mira/)
    await a.s.syncNow()
    await a.s.shares!.stop((await a.s.shares!.state())!.by_me[0].id)
    await b.s.syncNow()
    expect(await entries(b)).toEqual([])
    expect(await b.cache.get('runs', run.id)).toBeUndefined()
  })
})

it('a witness signs, and the name is in the record and the folder', async () => {
  const x = (await a.cache.get('experiments', X))!.data
  await a.s.save('experiments', { ...x, status: 'done', signed_at: new Date().toISOString(), signed_by: 'Mira' })
  await a.s.syncNow()
  await a.s.shares!.askWitness(X, USER_B, '1-0-1 First')
  await b.s.syncNow()
  const [asked] = (await b.s.shares!.together())!.asked_of_me
  await b.s.shares!.answerWitness(asked.id, true)
  expect((await b.s.shares!.together())!.asked_of_me).toEqual([])
  await a.s.syncNow()
  expect((await a.cache.get('experiments', X))!.data.witnesses).toMatchObject([{ name: 'Lena' }])
  await a.s.onFolderConnected()
  // (An older state of the record is kept beside it.)
  expect(a.disk.files().filter((f) => f.includes(X)).some((f) => a.disk.read(f)!.includes('"name": "Lena"'))).toBe(true)
  // A correction afterwards takes nothing away and is not refused.
  await a.s.save('experiments', { ...(await a.cache.get('experiments', X))!.data, corrections: [{ id: '1', at: 'x', author: 'Mira', reason: 'r', text: 't' }] })
  expect(await a.s.syncNow()).toMatchObject({ rejected: 0 })
  expect((await a.cache.get('experiments', X))!.data).toMatchObject({ witnesses: [{ name: 'Lena' }], corrections: [{ id: '1' }] })
})

it('handed over: what was shared becomes the successor\'s own, folder and all', async () => {
  const tick = await log(b, 'step_done')
  await b.s.syncNow()
  const admin = new PgliteRemote(db, USER_C)
  await admin.lab.call('admin_set_active', { p_user: USER_A, p_on: false })
  await admin.lab.call('admin_hand_over', { p_from: USER_A, p_to: USER_B, p_all: true })
  await b.s.syncNow()
  await b.s.syncNow()
  const own = await b.cache.list('projects')
  expect(own.map((r) => r.data)).toMatchObject([{ id: P, code: '0001', handed_from: 'Mira' }])
  for (const [kind, x] of [['projects', P], ['experiments', X], ['runs', run.id], ['run_entries', tick.id]] as const) {
    const rec = await b.cache.get(kind, x)
    expect(rec, kind).toBeDefined()
    expect(rec!.owner, kind).toBeUndefined()
  }
  await b.s.onFolderConnected()
  for (const x of [P, X, run.id, tick.id]) expect(b.inFolder(x)).toBe(true)
  // And it can go on: the new owner finishes the run.
  await b.s.save('runs', closeRun(toRun((await b.cache.get('runs', run.id))!.data), 'finished') as unknown as Row)
  await b.s.save('projects', { ...own[0].data, name: 'Mine now' })
  expect(await b.s.syncNow()).toMatchObject({ rejected: 0 })
})
