import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { NewExperimentPage } from '../../src/experiments/NewExperimentPage'
import { ExperimentPage, ProjectPage, ProjectsPage } from '../../src/projects/ProjectsPages'
import { ProtocolPage, ProtocolsPage } from '../../src/protocols/ProtocolPages'
import { LocalCache } from '../../src/storage/cache'
import { FolderStore } from '../../src/storage/folder/folderStore'
import { Storage } from '../../src/storage/storage'
import { StorageProvider } from '../../src/storage/StorageProvider'
import { MemoryRemote } from '../../src/storage/sync/memoryRemote'
import { FakeDirHandle, FakeDisk, memoryHandleStore } from '../fakes/fakeFs'
import { quietSync } from '../fakes/quietSync'

// Step 1 screens against real storage: a Mac with a (fake) iCloud folder, and a phone.

let n = 0
const ROOT = 'iCloud/Axolotl'

async function mac() {
  const disk = new FakeDisk()
  disk.mkdir(ROOT)
  const folder = new FolderStore(memoryHandleStore(), { supported: true, picker: async () => new FakeDirHandle(disk, ROOT), newId: () => 'lab' })
  const storage = new Storage(await LocalCache.open(`ui-mac-${n++}`), folder, new MemoryRemote())
  await folder.connect()
  await quietSync(storage)
  const files = (dir: string) => [...((disk.lookup(`${ROOT}/${dir}`) as { children?: Map<string, unknown> })?.children?.keys() ?? [])]
  const json = (path: string) => JSON.parse(disk.read(`${ROOT}/${path}`)!)
  return { storage, files, json }
}

function app(storage: Storage, path: string) {
  return render(
    <StorageProvider storage={storage}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/projects" element={<ProjectsPage />} />
          <Route path="/projects/:id" element={<ProjectPage />} />
          <Route path="/experiments/new" element={<NewExperimentPage />} />
          <Route path="/experiments/:id" element={<ExperimentPage />} />
          <Route path="/protocols" element={<ProtocolsPage />} />
          <Route path="/protocols/:templateId" element={<ProtocolPage />} />
        </Routes>
      </MemoryRouter>
    </StorageProvider>,
  )
}

beforeEach(() => {
  vi.spyOn(window, 'confirm').mockReturnValue(true)
})

describe('projects and experiments', () => {
  it('codes are handed out (1, then 1-0-1, 1-0-2) and each is a file in the folder', async () => {
    const m = await mac()
    const user = userEvent.setup()
    app(m.storage, '/projects')
    await user.click(await screen.findByRole('button', { name: 'New project' }))
    await user.type(screen.getByLabelText('Name'), 'PfEMP1 knock-outs')
    await user.click(screen.getByRole('button', { name: 'Create project' }))

    await screen.findByRole('heading', { name: 'PfEMP1 knock-outs' })
    await user.click(screen.getByRole('tab', { name: /Experiments/ }))
    for (const name of ['Sync 3D7', 'Transfect']) {
      await user.click(screen.getByRole('button', { name: 'New experiment' }))
      await user.type(await screen.findByLabelText('Name'), name)
      await user.click(screen.getByLabelText('Put it on the calendar'))
      await user.click(screen.getByRole('button', { name: 'Create experiment' }))
      await screen.findByRole('heading', { name })
      // The new-experiment page replaced itself, so one step back is the project.
      await user.click(screen.getByRole('button', { name: 'Back' }))
      await user.click(await screen.findByRole('tab', { name: /Experiments/ }))
    }
    // Shown without the padding they are stored with.
    expect(screen.getByText('1-0-1')).toBeInTheDocument()
    expect(screen.getByText('1-0-2')).toBeInTheDocument()

    const [p] = m.files('projects')
    expect(m.json(`projects/${p}`)).toMatchObject({ code: '0001', name: 'PfEMP1 knock-outs', status: 'active' })
    const codes = m.files('experiments').map((f) => m.json(`experiments/${f}`).code)
    expect(codes.sort()).toEqual(['0001-0000-0001', '0001-0000-0002'])

    // a sub-project gets 1-1, and its experiments 1-1-1
    await user.click(screen.getByRole('tab', { name: 'Overview' }))
    await user.click(screen.getByRole('button', { name: '+ New sub-project' }))
    const panel = within(screen.getByRole('dialog', { name: 'New sub-project' }))
    expect(panel.getByText(/code 1-1$/)).toBeInTheDocument()
    await user.type(panel.getByLabelText('Name'), 'KO lines')
    await user.click(panel.getByRole('button', { name: 'Create sub-project' }))
    await screen.findByRole('heading', { name: 'KO lines' })
    await user.click(screen.getByRole('tab', { name: /Experiments/ }))
    await user.click(screen.getByRole('button', { name: 'New experiment' }))
    await user.type(await screen.findByLabelText('Name'), 'Clone 1')
    await user.click(screen.getByLabelText('Put it on the calendar'))
    await user.click(screen.getByRole('button', { name: 'Create experiment' }))
    await screen.findByRole('heading', { name: 'Clone 1' })
    expect(screen.getByText('1-1-1')).toBeInTheDocument()
  })
})

describe('protocol builder', () => {
  it('builds a draft, locks it, then edits it as v2', async () => {
    const m = await mac()
    const user = userEvent.setup()
    app(m.storage, '/protocols')
    await user.click(await screen.findByRole('button', { name: 'New protocol' }))

    const name = await screen.findByLabelText('Protocol name')
    await user.clear(name)
    await user.type(name, 'Sorbitol sync')
    await user.click(screen.getByRole('button', { name: 'Add Timer' }))
    await user.click(screen.getByRole('button', { name: 'Add Text' }))
    await user.type(screen.getByLabelText('Instruction'), 'Spin 5 min')
    // move the text above the timer
    await user.click(screen.getByRole('button', { name: 'Move Text up' }))

    const steps = within(screen.getByRole('list', { name: 'Protocol steps' }))
    await waitFor(() => expect(steps.getAllByRole('listitem')[0]).toHaveTextContent('Spin 5 min'))
    await screen.findByText('Saved to folder', {}, { timeout: 3000 })

    const [file] = m.files('protocols')
    const saved = m.json(`protocols/${file}`)
    expect(saved).toMatchObject({ name: 'Sorbitol sync', version_no: 1, locked: false })
    expect(saved.modules.map((x: { type: string }) => x.type)).toEqual(['text', 'timer'])

    await user.click(screen.getByRole('button', { name: 'Lock v1' }))
    await screen.findByRole('button', { name: 'Edit as v2' })
    expect(m.json(`protocols/${file}`).locked).toBe(true)
    // the locked version is shown read-only
    expect(screen.queryByLabelText('Protocol name')).toBeNull()

    await user.click(screen.getByRole('button', { name: 'Edit as v2' }))
    await screen.findByRole('button', { name: 'Lock v2' })
    const versions = m.files('protocols').map((f) => m.json(`protocols/${f}`))
    expect(versions.map((v) => [v.version_no, v.locked]).sort()).toEqual([
      [1, true],
      [2, false],
    ])
    expect(versions[0].template_id).toBe(versions[1].template_id)
  })
})

describe('on the phone', () => {
  it('protocols are read-only', async () => {
    const remote = new MemoryRemote()
    await remote.upsert('protocol_versions', { id: 'v1', template_id: 't1', version_no: 1, name: 'Sorbitol sync', modules: [{ id: 'a', type: 'text', body: 'Spin **5 min**' }], locked: true, tags: [], folder: null })
    const folder = new FolderStore(memoryHandleStore(), { supported: false, picker: async () => Promise.reject(new Error()) })
    const storage = new Storage(await LocalCache.open(`ui-phone-${n++}`), folder, remote)
    await storage.start()
    await storage.syncNow()
    app(storage, '/protocols/t1')
    expect(await screen.findByText('5 min')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Edit as/ })).toBeNull()
    expect(screen.queryByLabelText('Protocol name')).toBeNull()
  })
})
