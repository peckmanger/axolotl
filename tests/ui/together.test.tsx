import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { AuthProvider } from '../../src/auth/AuthProvider'
import { MemoryAuthBackend } from '../../src/auth/memoryBackend'
import { toVersion, versionRow } from '../../src/domain/protocols'
import { newRun, type Run } from '../../src/domain/runs'
import { ExperimentPage, ProjectPage } from '../../src/projects/ProjectsPages'
import { RunPage } from '../../src/runs/RunPage'
import { TimerBar } from '../../src/runs/TimerBar'
import { SettingsPage } from '../../src/settings/SettingsPage'
import { SharedPage } from '../../src/sharing/SharedPage'
import { WitnessPage } from '../../src/sharing/WitnessPage'
import { Alerts } from '../../src/shell/Alerts'
import { LocalCache } from '../../src/storage/cache'
import { FolderStore } from '../../src/storage/folder/folderStore'
import type { Row } from '../../src/storage/kinds'
import { Storage } from '../../src/storage/storage'
import { StorageProvider } from '../../src/storage/StorageProvider'
import { freshDb, USER_A, USER_B, type Db } from '../db/pg'
import { FakeDirHandle, FakeDisk, memoryHandleStore } from '../fakes/fakeFs'
import { PgliteRemote } from '../fakes/pgliteRemote'

// Working together as the people on it see it: Mira owns the experiment, Lena
// works along and later witnesses it, and the admin hands it to her.

const ADMIN = '00000000-0000-4000-8000-00000000000c'
let db: Db
let n = 0
let mira: Storage
let lena: Storage
let run: Run
const id = () => crypto.randomUUID()
const [P, X] = [id(), id()]

async function computer(user: string) {
  const disk = new FakeDisk()
  disk.mkdir('Lab')
  const folder = new FolderStore(memoryHandleStore(), { supported: true, picker: async () => new FakeDirHandle(disk, 'Lab') })
  const s = new Storage(await LocalCache.open(`ui-together-${n++}`), folder, new PgliteRemote(db, user))
  await folder.connect()
  await s.syncNow()
  return s
}

function show(storage: Storage, path: string) {
  cleanup()
  return render(
    <AuthProvider backend={new MemoryAuthBackend()}>
      <StorageProvider storage={storage}>
        <MemoryRouter initialEntries={[path]}>
          <Alerts />
          <TimerBar />
          <Routes>
            <Route path="/shared" element={<SharedPage />} />
            <Route path="/projects/:id" element={<ProjectPage />} />
            <Route path="/experiments/:id" element={<ExperimentPage />} />
            <Route path="/runs/:id" element={<RunPage />} />
            <Route path="/witness/:id" element={<WitnessPage />} />
            <Route path="/settings/:section" element={<SettingsPage />} />
          </Routes>
        </MemoryRouter>
      </StorageProvider>
    </AuthProvider>,
  )
}

beforeEach(async () => {
  localStorage.clear()
  sessionStorage.clear()
  vi.spyOn(window, 'confirm').mockReturnValue(true)
  db = await freshDb()
  await db.exec(`insert into auth.users (id, email) values ('${ADMIN}', 'c@x.org'); insert into admins (user_id) values ('${ADMIN}');
    update profiles set display_name = 'Mira' where id = '${USER_A}'; update profiles set display_name = 'Lena' where id = '${USER_B}'`)
  mira = await computer(USER_A)
  lena = await computer(USER_B)
  const modules = [
    { id: 'a', type: 'text', body: 'Pick a colony.' },
    { id: 't', type: 'timer', label: 'Lysis', seconds: 600 },
  ]
  const v = toVersion({ id: id(), template_id: id(), version_no: 1, name: 'Colony PCR', folder: null, tags: [], modules, schema_version: 1, locked: true, deleted_at: null })
  await mira.save('protocol_versions', versionRow(v) as unknown as Row)
  await mira.save('projects', { id: P, parent_id: null, code: '0001', name: 'Knock-outs', status: 'active', colour: '#00a9cc' })
  await mira.save('experiments', { id: X, project_id: P, code: '0001-0000-0001', name: 'First screen', status: 'planned', planned_date: null, protocol_template_id: v.template_id, notes: null, results: '', settings: { protocols: [{ templateId: v.template_id }] } })
  run = newRun(v, X)
  sessionStorage.setItem(`axolotl:run-intro:${run.id}`, '1')
  await mira.save('runs', run as unknown as Row)
  await mira.syncNow()
}, 60000)

it('two people in one run: added from the run, ticking and noting with their names', async () => {
  const user = userEvent.setup()
  show(mira, `/runs/${run.id}`)
  expect(screen.queryByText('On this experiment')).toBeNull()
  await user.click(await screen.findByRole('button', { name: 'Add people' }))
  const dialog = await screen.findByRole('dialog')
  expect(within(dialog).queryByRole('radio')).toBeNull()
  await user.selectOptions(await within(dialog).findByRole('combobox'), 'Lena')
  await user.click(within(dialog).getByRole('button', { name: 'Ask them' }))
  await within(dialog).findByText('Sent.')

  await lena.syncNow()
  show(lena, '/shared')
  await user.click(await screen.findByRole('button', { name: 'Accept' }))
  await user.click(await screen.findByRole('link', { name: 'Running now' }))
  await screen.findByRole('heading', { name: 'Step 1 of 2' })
  const crew = await screen.findByRole('region', { name: 'On this experiment' })
  expect(crew).toHaveTextContent(/Mira.*the record is theirs.*Lena \(you\).*Can tick steps/)
  for (const name of ['Add people', 'Abandon run', 'Finish run']) expect(screen.queryByRole('button', { name })).toBeNull()
  await user.click(screen.getByRole('button', { name: 'Note' }))
  await user.type(screen.getByRole('textbox', { name: 'Note' }), 'Small colonies')
  await user.click(screen.getByRole('button', { name: 'Save note' }))
  await screen.findByText(/note by Lena/)
  await user.click(screen.getByRole('button', { name: '✓ Done' }))
  await user.click(await screen.findByRole('button', { name: /start/i }))
  // Her timer runs along on every screen of hers.
  await waitFor(() => expect(screen.getByRole('status', { name: 'Running timers' })).toHaveTextContent('Lysis'))
  await lena.syncNow()
  await mira.syncNow()

  show(mira, `/runs/${run.id}`)
  await screen.findByText(/note by Lena/)
  expect(screen.getByText('Done')).toBeInTheDocument()
  expect(screen.getByText(/^Lena, \d\d:\d\d$/)).toBeInTheDocument()
  expect(await screen.findByRole('region', { name: 'On this experiment' })).toHaveTextContent(/Mira \(you\).*the record is yours.*Lena/)
  expect(screen.getByRole('button', { name: 'Abandon run' })).toBeInTheDocument()
}, 60000)

it('a witness: asked on the signed experiment, reads it, signs it', async () => {
  const user = userEvent.setup()
  await mira.save('experiments', { ...(await mira.list('experiments'))[0].data, status: 'done', signed_at: new Date().toISOString(), signed_by: 'Mira' })
  await mira.syncNow()
  show(mira, `/experiments/${X}`)
  await user.selectOptions(await screen.findByRole('combobox', { name: 'Witness' }), 'Lena')
  await user.click(screen.getByRole('button', { name: 'Ask to witness' }))
  await screen.findByText(/Lena has been asked to sign as a witness/)

  await lena.syncNow()
  show(lena, '/shared')
  await user.click(await screen.findByRole('link', { name: 'Mira asks you to witness 1-0-1 First screen' }))
  const frame = await screen.findByTitle('The record of First screen')
  expect(frame.getAttribute('srcdoc')).toContain('Colony PCR')
  expect(frame).toHaveAttribute('sandbox', '')
  await user.click(screen.getByRole('button', { name: 'Sign as witness' }))
  await waitFor(() => expect(screen.queryByRole('link', { name: /asks you to witness/ })).toBeNull())

  await mira.syncNow()
  show(mira, `/experiments/${X}`)
  expect(await screen.findByText(/Witnessed by/)).toHaveTextContent('Witnessed by Lena on')
  expect(screen.queryByText(/has been asked/)).toBeNull()
}, 60000)

it('an admin hands over what a closed account owned', async () => {
  const user = userEvent.setup()
  const admin = await computer(ADMIN)
  show(admin, '/settings/admin')
  await user.click(await screen.findByRole('button', { name: 'Change Mira' }))
  expect(screen.queryByText('Hand over')).toBeNull()
  await user.click(screen.getByRole('button', { name: /^Deactivate/ }))
  await screen.findByText(/1 project, 1 experiment, 1 protocol version/)
  await user.selectOptions(screen.getByRole('combobox', { name: 'Hand over to' }), 'Lena')
  await user.click(screen.getByRole('button', { name: 'Hand over' }))
  await screen.findByText(/has it after the next sync/)
  await screen.findByText('Mira owns nothing that can be handed over.')

  await lena.syncNow()
  show(lena, `/projects/${P}`)
  await screen.findByRole('heading', { name: 'Knock-outs' })
  expect(screen.getByText('From Mira')).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Edit project' })).toBeInTheDocument()
}, 60000)
