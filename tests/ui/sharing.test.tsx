import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { NotePage } from '../../src/notes/NotesPages'
import { CalendarPage } from '../../src/plan/CalendarPage'
import { NewExperimentPage } from '../../src/experiments/NewExperimentPage'
import { ExperimentPage, ProjectPage, ProjectsPage } from '../../src/projects/ProjectsPages'
import { ProtocolPage, ProtocolsPage } from '../../src/protocols/ProtocolPages'
import { Alerts } from '../../src/shell/Alerts'
import { SharedPage } from '../../src/sharing/SharedPage'
import { LocalCache } from '../../src/storage/cache'
import { FolderStore } from '../../src/storage/folder/folderStore'
import { Storage } from '../../src/storage/storage'
import { StorageProvider } from '../../src/storage/StorageProvider'
import { freshDb, USER_A, USER_B, type Db } from '../db/pg'
import { FakeDirHandle, FakeDisk, memoryHandleStore } from '../fakes/fakeFs'
import { PgliteRemote } from '../fakes/pgliteRemote'
import { today } from '../../src/domain/calendar'

// Sharing as two people see it: Mira offers, Lena answers and works along.

let db: Db
let n = 0
const id = () => crypto.randomUUID()

async function computer(user: string) {
  const disk = new FakeDisk()
  disk.mkdir('Lab')
  const folder = new FolderStore(memoryHandleStore(), { supported: true, picker: async () => new FakeDirHandle(disk, 'Lab') })
  const s = new Storage(await LocalCache.open(`ui-share-${n++}`), folder, new PgliteRemote(db, user))
  await folder.connect()
  await s.syncNow()
  return s
}
let mira: Storage
let lena: Storage

function show(storage: Storage, path: string) {
  cleanup()
  return render(
    <StorageProvider storage={storage}>
      <MemoryRouter initialEntries={[path]}>
        <Alerts />
        <Routes>
          <Route path="/shared" element={<SharedPage />} />
          <Route path="/projects" element={<ProjectsPage />} />
          <Route path="/projects/:id" element={<ProjectPage />} />
          <Route path="/experiments/new" element={<NewExperimentPage />} />
          <Route path="/experiments/:id" element={<ExperimentPage />} />
          <Route path="/protocols" element={<ProtocolsPage />} />
          <Route path="/protocols/:templateId" element={<ProtocolPage />} />
          <Route path="/notes/:id" element={<NotePage />} />
          <Route path="/calendar" element={<CalendarPage />} />
        </Routes>
      </MemoryRouter>
    </StorageProvider>,
  )
}

const P = id()
const X = id()
const T = id()
const V = id()
const NOTE = id()

beforeEach(async () => {
  localStorage.clear()
  vi.spyOn(window, 'confirm').mockReturnValue(true)
  db = await freshDb()
  await db.exec(`update profiles set display_name = 'Mira' where id = '${USER_A}'; update profiles set display_name = 'Lena' where id = '${USER_B}'`)
  mira = await computer(USER_A)
  lena = await computer(USER_B)
  await mira.save('projects', { id: P, parent_id: null, code: '0007', name: 'Knock-outs', status: 'active', colour: '#00a9cc' })
  await mira.save('protocol_versions', { id: V, template_id: T, version_no: 1, name: 'Colony PCR', folder: null, tags: [], modules: [{ id: 'a', type: 'text', body: 'Pick a colony.' }], schema_version: 1, locked: true, deleted_at: null })
  await mira.save('experiments', { id: X, project_id: P, code: '0007-0000-0001', name: 'First screen', status: 'planned', planned_date: null, protocol_template_id: T, notes: null, results: '', settings: { protocols: [{ templateId: T }] } })
  await mira.save('notes', { id: NOTE, title: 'Read me', body: 'Use the old primers.', project_id: P, tags: [], pinned: false, edited_at: new Date().toISOString() })
  await mira.syncNow()
}, 60000)

async function offer(user: ReturnType<typeof userEvent.setup>, path: string, how: 'copy' | 'collaborate') {
  show(mira, path)
  await user.click(await screen.findByRole('button', { name: 'Share' }))
  const dialog = await screen.findByRole('dialog')
  await user.selectOptions(await within(dialog).findByRole('combobox'), 'Lena')
  await user.click(within(dialog).getByRole('radio', { name: how === 'copy' ? /Send a copy/ : /Collaborate/ }))
  await user.click(within(dialog).getByRole('button', { name: how === 'copy' ? 'Send the copy' : 'Ask them' }))
  await within(dialog).findByText('Sent.')
}

describe('sharing', () => {
  it('a project: offered, accepted, C1, and worked on by both', async () => {
    const user = userEvent.setup()
    await offer(user, `/projects/${P}`, 'collaborate')

    await lena.syncNow()
    show(lena, '/shared')
    expect(await screen.findByRole('link', { name: 'Mira wants to share a project' })).toHaveAttribute('href', '/shared')
    await screen.findByText('Mira wants to share “Knock-outs”')
    await user.click(screen.getByRole('button', { name: 'Accept' }))
    expect(await screen.findByText('C1')).toBeInTheDocument()
    await screen.findByText(/1 experiment, 1 protocol · you can edit/)
    await waitFor(() => expect(screen.queryByText(/wants to share/)).toBeNull())

    show(lena, '/projects')
    await user.click(await screen.findByRole('link', { name: /C1.*Knock-outs.*Mira/ }))
    await screen.findByRole('heading', { name: 'Knock-outs' })
    expect(await screen.findByText(/You both work on this one/)).toBeInTheDocument()
    expect((await screen.findAllByText('C1-0-1')).length).toBeGreaterThan(0)
    // What is Mira's to do is not offered.
    for (const name of ['Share', 'Start run', '+ New sub-project', '+ New note', 'Pin']) expect(screen.queryByRole('button', { name })).toBeNull()

    show(lena, `/experiments/new?project=${P}`)
    await screen.findByText('This experiment will be C1-0-2.')
    await user.type(screen.getByLabelText('Name'), 'Second screen')
    await user.click(screen.getByRole('button', { name: 'Create experiment' }))
    await screen.findByRole('heading', { name: 'Second screen' })
    expect(screen.queryByRole('button', { name: 'Delete experiment' })).toBeNull()

    show(lena, `/experiments/${X}`)
    const name = await screen.findByLabelText('Name')
    await user.clear(name)
    await user.type(name, 'First screen, again{Enter}')
    await screen.findByText('Last saved by you')
    await lena.syncNow()
    show(lena, `/experiments/${X}`)
    await screen.findByText('Last saved by you')
    await mira.syncNow()

    show(mira, `/experiments/${X}`)
    await screen.findByRole('heading', { name: 'First screen, again' })
    await screen.findByText('Last saved by Lena')
    expect((await mira.list('experiments')).map((r) => r.data.code).sort()).toEqual(['0007-0000-0001', '0007-0000-0002'])

    show(lena, `/notes/${NOTE}`)
    await screen.findByText('Use the old primers.')
    expect(screen.queryByRole('textbox')).toBeNull()
  }, 60000)

  it('an experiment shared alone: its protocol is there to read, its runs are not started', async () => {
    const user = userEvent.setup()
    await offer(user, `/experiments/${X}`, 'collaborate')
    await lena.syncNow()
    show(lena, '/shared')
    await user.click(await screen.findByRole('button', { name: 'Accept' }))
    await user.click(await screen.findByRole('link', { name: 'Open' }))
    await screen.findByRole('heading', { name: 'First screen' })
    await screen.findByText(/You both work on this one/)
    expect(await screen.findByLabelText('Name')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Start run' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Sign experiment' })).toBeNull()

    show(lena, `/protocols/${T}`)
    await screen.findByText(/Shared with you to read/)
    expect(screen.queryByRole('button', { name: /Edit as/ })).toBeNull()
    expect(screen.getByRole('button', { name: 'Duplicate' })).toBeInTheDocument()
    show(lena, '/protocols')
    await screen.findByText('No protocols yet')
  }, 60000)

  it('a protocol sent as a copy is Lena\'s own', async () => {
    const user = userEvent.setup()
    await offer(user, `/protocols/${T}`, 'copy')
    await lena.syncNow()
    show(lena, '/shared')
    await screen.findByText(/you get your own/)
    await user.click(await screen.findByRole('button', { name: 'Accept' }))
    await user.click(await screen.findByRole('link', { name: 'Open' }))
    await screen.findByRole('heading', { name: 'Colony PCR' })
    expect(await screen.findByRole('button', { name: 'Edit as v2' })).toBeInTheDocument()
    expect(screen.queryByText(/You both/)).toBeNull()
  }, 60000)

  it('Mira sees who has it, and stops', async () => {
    const user = userEvent.setup()
    await offer(user, `/protocols/${T}`, 'collaborate')
    await lena.syncNow()
    show(lena, '/shared')
    await user.click(await screen.findByRole('button', { name: 'Accept' }))
    await screen.findByRole('link', { name: 'Open' })
    await mira.syncNow()
    show(mira, '/shared')
    await user.click(await screen.findByRole('tab', { name: /Shared by me/ }))
    await screen.findByText('Accepted')
    await user.click(screen.getByRole('button', { name: 'Stop' }))
    await screen.findByText('You are not sharing anything')
    await lena.syncNow()
    show(lena, `/protocols/${T}`)
    await screen.findByText('Protocol not found')
  }, 60000)

  it('a calendar is drawn over your own, to look at, and switched off per person', async () => {
    const user = userEvent.setup()
    await mira.save('calendar_events', { id: id(), title: 'Microscope', kind: 'event', starts_at: `${today()}T10:00:00.000Z`, all_day: true, exdates: [] })
    show(mira, '/calendar?view=day')
    await user.click(await screen.findByRole('button', { name: 'Share' }))
    const dialog = await screen.findByRole('dialog')
    await user.selectOptions(await within(dialog).findByRole('combobox'), 'Lena')
    await user.click(within(dialog).getByRole('button', { name: 'Share it' }))
    await within(dialog).findByText('Sent.')

    await lena.syncNow()
    show(lena, '/shared')
    await screen.findByText('Mira wants to share their calendar')
    await user.click(await screen.findByRole('button', { name: 'Accept' }))
    expect(await screen.findByRole('switch', { name: 'Show calendar' })).toBeChecked()

    show(lena, '/calendar?view=day')
    const entry = await screen.findByRole('button', { name: /Microscope/ })
    expect(entry).toHaveTextContent('Mira')
    await user.click(entry)
    expect(screen.queryByRole('dialog')).toBeNull()
    await user.click(screen.getByRole('checkbox', { name: 'Mira' }))
    await waitFor(() => expect(screen.queryByRole('button', { name: /Microscope/ })).toBeNull())
  }, 60000)
})
