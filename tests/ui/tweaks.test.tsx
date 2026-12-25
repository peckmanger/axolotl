import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { answerCalc, experimentCalcTarget } from '../../src/calc/link'
import { newModule } from '../../src/domain/modules'
import { newNote, noteRow } from '../../src/domain/notes'
import { experimentRow, projectRow, toExperiment, type Experiment, type Project } from '../../src/domain/projects'
import { newProtocol, toVersion, versionRow } from '../../src/domain/protocols'
import { newRun } from '../../src/domain/runs'
import { newTask, taskRow } from '../../src/domain/tasks'
import { ExperimentPage, ProjectPage } from '../../src/projects/ProjectsPages'
import { ProtocolPage, ProtocolsPage } from '../../src/protocols/ProtocolPages'
import { SettingsPage } from '../../src/settings/SettingsPage'
import { LocalCache } from '../../src/storage/cache'
import { FolderStore } from '../../src/storage/folder/folderStore'
import type { Row } from '../../src/storage/kinds'
import { Storage } from '../../src/storage/storage'
import { StorageProvider } from '../../src/storage/StorageProvider'
import { MemoryRemote } from '../../src/storage/sync/memoryRemote'
import { FakeDirHandle, FakeDisk, memoryHandleStore } from '../fakes/fakeFs'
import { quietSync } from '../fakes/quietSync'

// Paul's small tweaks of 1 December, against real storage on a Mac with a (fake) folder.

let n = 0
const ROOT = 'iCloud/Axolotl'

async function mac() {
  const disk = new FakeDisk()
  disk.mkdir(ROOT)
  const folder = new FolderStore(memoryHandleStore(), { supported: true, picker: async () => new FakeDirHandle(disk, ROOT), newId: () => 'lab' })
  const storage = new Storage(await LocalCache.open(`ui-tweaks-${n++}`), folder, new MemoryRemote())
  await folder.connect()
  await quietSync(storage)
  return storage
}

function app(storage: Storage, path: string) {
  return render(
    <StorageProvider storage={storage}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/settings" element={<SettingsPage />} />
          <Route path="/settings/:section" element={<SettingsPage />} />
          <Route path="/protocols" element={<ProtocolsPage />} />
          <Route path="/protocols/:templateId" element={<ProtocolPage />} />
          <Route path="/projects/:id" element={<ProjectPage />} />
          <Route path="/experiments/:id" element={<ExperimentPage />} />
          <Route path="/calc/:id" element={<p>calculator open</p>} />
          <Route path="/notes/:id" element={<p>note open</p>} />
          <Route path="*" element={<p>elsewhere</p>} />
        </Routes>
      </MemoryRouter>
    </StorageProvider>,
  )
}

const project: Project = { id: crypto.randomUUID(), parent_id: null, code: '0001', name: 'Knock-outs', colour: '#ff5000', status: 'active', due_date: null, notes: null }
const exp = (over: Partial<Experiment> = {}): Experiment => ({
  ...toExperiment({ id: crypto.randomUUID(), project_id: project.id, code: '0001-0000-0001', name: 'Gel check', status: 'planned', settings: {} }),
  ...over,
})

beforeEach(() => {
  vi.spyOn(window, 'confirm').mockReturnValue(true)
})

describe('settings', () => {
  it('is split into parts with a list to move between them', async () => {
    const storage = await mac()
    const user = userEvent.setup()
    app(storage, '/settings')
    expect(await screen.findByRole('heading', { level: 1, name: 'Appearance' })).toBeInTheDocument()
    const nav = screen.getByRole('navigation', { name: 'Settings' })
    expect(within(nav).getAllByRole('link').map((a) => a.textContent)).toEqual([
      'You and your lab',
      'Appearance',
      'Sidebar',
      'Plan overview',
      'Prep-ahead',
      'To-dos',
      'Working hours',
      'Storage',
      'Notifications',
      'Protocol editor',
      'Calculation rules',
      'Mouse House',
      'Parasite lines',
      'Papers',
      'Instruments',
      'Restriction enzymes',
      'Keyboard shortcuts',
      'Backup and security',
      'Security',
      'About',
      'Archive',
    ])
    await user.click(within(nav).getByRole('link', { name: 'Archive' }))
    expect(await screen.findByRole('heading', { name: 'Protocol archive' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Archived and deleted' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Purge a project' })).toBeInTheDocument()
  })
})

describe('the protocol archive', () => {
  it('archive from the protocol, restore or delete for good from Settings', async () => {
    const storage = await mac()
    const v = { ...newProtocol('Miniprep', null), locked: true }
    await storage.save('protocol_versions', versionRow(v))
    const user = userEvent.setup()
    const view = app(storage, `/protocols/${v.template_id}`)

    await user.click(await screen.findByRole('button', { name: 'Archive' }))
    // Back in the library, which no longer lists it.
    expect(await screen.findByText(/1 protocol is in the archive/)).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: /Miniprep/ })).toBeNull()
    // The library re-reads as soon as the protocol is archived; the row
    // reaches the cache in the same pass, just after.
    await waitFor(async () => expect(toVersion((await storage.cache.get('protocol_versions', v.id))!.data).archived_at).toBeTruthy())
    view.unmount()

    app(storage, '/settings/archive')
    const archive = (await screen.findByRole('heading', { name: 'Protocol archive' })).closest('section')!
    await user.click(await within(archive).findByRole('button', { name: 'Restore' }))
    await waitFor(async () => expect(toVersion((await storage.cache.get('protocol_versions', v.id))!.data).archived_at).toBeNull())
    expect(await within(archive).findByText('The archive is empty.')).toBeInTheDocument()

    await storage.save('protocol_versions', versionRow({ ...v, archived_at: new Date().toISOString() }))
    await user.click(await within(archive).findByRole('button', { name: 'Delete for good' }))
    await waitFor(async () => expect(await storage.cache.get('protocol_versions', v.id)).toBeUndefined())
  })
})

describe('purging a project', () => {
  it('takes every experiment and what hangs off them, keeps notes and runs', async () => {
    const storage = await mac()
    const x = exp()
    await storage.save('projects', projectRow(project))
    await storage.save('experiments', experimentRow(x))
    await storage.save('tasks', taskRow(newTask('Pour gel', project.id, null, x.id)))
    const note = newNote({ title: 'Ideas', project_id: project.id })
    await storage.save('notes', noteRow(note))
    const v = { ...newProtocol('Gel', null), locked: true }
    await storage.save('protocol_versions', versionRow(v))
    const run = newRun(v, x.id)
    await storage.save('runs', run as unknown as Row)

    const user = userEvent.setup()
    app(storage, '/settings/archive')
    await screen.findByRole('option', { name: /Knock-outs/ })
    await user.selectOptions(screen.getByLabelText('Project'), project.id)
    expect(screen.getByText(/1 experiment \(all of them/)).toBeInTheDocument()
    expect(screen.getByText('1 to-do')).toBeInTheDocument()
    await user.type(screen.getByLabelText(/to confirm/), '1')
    await user.click(screen.getByRole('button', { name: 'Purge 1 for good' }))

    await screen.findByText(/is gone, along with everything under it/)
    // The message goes up as soon as the project and its experiments are
    // gone; what hangs off them is unpicked in the same pass, just after.
    await waitFor(async () => {
      expect(await storage.cache.get('experiments', x.id)).toBeUndefined()
      expect(await storage.cache.get('projects', project.id)).toBeUndefined()
      expect((await storage.cache.list('tasks')).length).toBe(0)
      expect((await storage.cache.get('notes', note.id))?.data.project_id).toBeNull()
    })
    expect(await storage.cache.get('runs', run.id)).toBeDefined()
  })
})

describe('the project page', () => {
  it('lists notes filed under the project and its experiments, and makes new ones there', async () => {
    const storage = await mac()
    const x = exp()
    await storage.save('projects', projectRow({ ...project, notes: 'Old free text' }))
    await storage.save('experiments', experimentRow(x))
    await storage.save('notes', noteRow(newNote({ title: 'Primer ideas', project_id: project.id })))
    await storage.save('notes', noteRow(newNote({ title: 'Gel photo', experiment_ref: x.id })))
    await storage.save('notes', noteRow(newNote({ title: 'Unrelated' })))
    const user = userEvent.setup()
    app(storage, `/projects/${project.id}`)

    expect(await screen.findByRole('link', { name: /Primer ideas/ })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /Gel photo/ })).toBeInTheDocument()
    expect(screen.queryByText('Unrelated')).toBeNull()
    expect(screen.getByDisplayValue('Old free text')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Turn this into a note' }))
    await screen.findByText('note open')
    // The note opens as soon as it is written; clearing the old free text off
    // the project happens in the same pass, just after.
    await waitFor(async () => {
      const notes = (await storage.cache.list('notes')).map((r) => r.data)
      expect(notes.find((d) => d.body === 'Old free text')).toMatchObject({ project_id: project.id })
      expect((await storage.cache.get('projects', project.id))?.data.notes).toBeNull()
    })
  })
})

describe('calculations on the experiment page', () => {
  it('opens the protocol calculator and keeps the answer as a deviation', async () => {
    const storage = await mac()
    const calc = { ...newModule('calculator'), calc: 'agarose' as const }
    const v = { ...newProtocol('Gel', null), locked: true, modules: [calc] }
    const x = exp({ protocol_template_id: v.template_id })
    await storage.save('projects', projectRow(project))
    await storage.save('protocol_versions', versionRow(v))
    await storage.save('experiments', experimentRow(x))
    const user = userEvent.setup()
    const view = app(storage, `/experiments/${x.id}`)

    await user.click(await screen.findByRole('button', { name: 'Adjust for this experiment' }))
    await screen.findByText('calculator open')
    view.unmount()
    // The calculator tab hands its answer back; the page collects it when you return.
    answerCalc(experimentCalcTarget(x.id, calc.id), { calc: 'agarose', inputs: { percent: '2' }, summary: '2 % gel', rows: [], savedAt: new Date().toISOString() })
    app(storage, `/experiments/${x.id}`)

    expect(await screen.findByText('Deviation', { selector: '.tag' })).toBeInTheDocument()
    await waitFor(async () =>
      expect(toExperiment((await storage.cache.get('experiments', x.id))!.data).settings.calcs).toEqual([
        expect.objectContaining({ moduleId: calc.id, result: expect.objectContaining({ summary: '2 % gel' }) }),
      ]),
    )
    expect(screen.getByRole('button', { name: /Back to the protocol/ })).toBeInTheDocument()
  })
})
