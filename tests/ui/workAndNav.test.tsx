import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { experimentRow, projectRow, type Experiment, type Project } from '../../src/domain/projects'
import { newTask, taskRow } from '../../src/domain/tasks'
import { currentWorkingHours, resetWorkingHoursForTests, WorkingHoursSync } from '../../src/lib/workingHoursStore'
import { TodosPage } from '../../src/plan/TodosPage'
import { ProjectPage } from '../../src/projects/ProjectsPages'
import { SettingsPage } from '../../src/settings/SettingsPage'
import { resetNavCacheForTests } from '../../src/shell/navPrefs'
import { LocalCache } from '../../src/storage/cache'
import { FolderStore } from '../../src/storage/folder/folderStore'
import { Storage } from '../../src/storage/storage'
import { StorageProvider } from '../../src/storage/StorageProvider'
import { MemoryRemote } from '../../src/storage/sync/memoryRemote'
import { FakeDirHandle, FakeDisk, memoryHandleStore } from '../fakes/fakeFs'
import { quietSync } from '../fakes/quietSync'

// Step 9.1: working hours and the sidebar layout in Settings, and the project
// overview's to-dos leading to the To-do page.

let n = 0
const ROOT = 'iCloud/Axolotl'

async function mac() {
  const disk = new FakeDisk()
  disk.mkdir(ROOT)
  const folder = new FolderStore(memoryHandleStore(), { supported: true, picker: async () => new FakeDirHandle(disk, ROOT), newId: () => 'lab' })
  const storage = new Storage(await LocalCache.open(`ui-work-nav-${n++}`), folder, new MemoryRemote())
  await folder.connect()
  await quietSync(storage)
  return { storage, disk }
}

function app(storage: Storage, path: string) {
  return render(
    <StorageProvider storage={storage}>
      <MemoryRouter initialEntries={[path]}>
        <WorkingHoursSync />
        <Routes>
          <Route path="/settings/:section" element={<SettingsPage />} />
          <Route path="/projects/:id" element={<ProjectPage />} />
          <Route path="/todos" element={<TodosPage />} />
          <Route path="*" element={<p>elsewhere</p>} />
        </Routes>
      </MemoryRouter>
    </StorageProvider>,
  )
}

beforeEach(() => {
  localStorage.clear()
  resetWorkingHoursForTests()
  resetNavCacheForTests()
})

describe('working hours', () => {
  it('are saved as a synced setting and the planner reads them', async () => {
    const { storage } = await mac()
    const user = userEvent.setup()
    app(storage, '/settings/hours')
    expect(await screen.findByRole('heading', { name: 'Working hours', level: 2 })).toBeInTheDocument()
    expect(currentWorkingHours()).toEqual({ start: '09:00', end: '18:00', days: [1, 2, 3, 4, 5] })

    await user.click(screen.getByRole('button', { name: 'Sat' }))
    const start = screen.getByLabelText('Day starts')
    await user.clear(start)
    await user.type(start, '08:00')
    await user.click(screen.getByRole('button', { name: 'Save working hours' }))

    await waitFor(() => expect(currentWorkingHours()).toEqual({ start: '08:00', end: '18:00', days: [1, 2, 3, 4, 5, 6] }))
    const rows = (await storage.cache.list('user_settings')).map((r) => r.data)
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ key: 'working_hours', value: { start: '08:00', days: [1, 2, 3, 4, 5, 6] } })
    expect(screen.getByText(/Now: Mon–Sat, 08:00–18:00/)).toBeInTheDocument()
  })

  it('refuses a day that ends before it starts', async () => {
    const { storage } = await mac()
    const user = userEvent.setup()
    app(storage, '/settings/hours')
    const end = await screen.findByLabelText('Day ends')
    await user.clear(end)
    await user.type(end, '07:00')
    expect(screen.getByText('The day has to end after it starts.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Save working hours' })).toBeDisabled()
  })
})

describe('the sidebar setting', () => {
  it('switches places off and moves them, on this device', async () => {
    const { storage } = await mac()
    const user = userEvent.setup()
    app(storage, '/settings/sidebar')
    const list = await screen.findByRole('list', { name: 'Places' })
    await user.click(within(list).getByRole('checkbox', { name: 'Projects' }))
    await user.click(within(list).getByRole('button', { name: 'Move Calculators up' }))
    // On the computer it offers sidebar or More, not the phone's bar.
    expect(within(list).queryByRole('button', { name: /Phone bar/ })).toBeNull()
    await user.click(within(list).getByRole('button', { name: 'Calculators: under More' }))
    // V2.9.0: the sidebar holds seven, so another only goes in once one comes out.
    expect(within(list).getByRole('button', { name: 'To-dos: under More' })).toBeDisabled()
    await user.click(within(list).getByRole('button', { name: 'Calculators: in the sidebar' }))
    await user.click(within(list).getByRole('button', { name: 'To-dos: under More' }))
    const saved = JSON.parse(localStorage.getItem('axolotl:nav') ?? '{}')
    expect(saved.hidden).toEqual(['/projects'])
    expect(saved.order.slice(-2)).toEqual(['/calc', '/todos'])
    expect(saved.main).toContain('/todos')
    expect(saved.main).not.toContain('/calc')
    // Back to the standard layout.
    await user.click(screen.getByRole('button', { name: 'Back to the standard layout' }))
    expect(localStorage.getItem('axolotl:nav')).toBeNull()
  })
})

describe("the project overview's to-dos", () => {
  it('lists the project and sub-project to-dos and opens the To-do page filtered to it', async () => {
    const { storage } = await mac()
    const p: Project = { id: crypto.randomUUID(), parent_id: null, code: '0007', name: 'Knock-outs', colour: '#ff5000', status: 'active', due_date: null, notes: null }
    const sub: Project = { ...p, id: crypto.randomUUID(), parent_id: p.id, code: '0007-0001', name: 'Guides' }
    const other: Project = { ...p, id: crypto.randomUUID(), code: '0008', name: 'Other' }
    for (const x of [p, sub, other]) await storage.save('projects', projectRow(x))
    await storage.save('tasks', taskRow(newTask('Order guides', p.id)))
    await storage.save('tasks', taskRow(newTask('Clone guide 3', sub.id)))
    await storage.save('tasks', taskRow(newTask('Not mine', other.id)))
    const user = userEvent.setup()
    app(storage, `/projects/${p.id}`)

    const tile = await screen.findByRole('region', { name: 'To-dos' })
    expect(await within(tile).findByText('Order guides')).toBeInTheDocument()
    expect(within(tile).getByText('Clone guide 3')).toBeInTheDocument()
    expect(within(tile).queryByText('Not mine')).toBeNull()

    await user.click(within(tile).getByRole('button', { name: /Open in To-dos/ }))
    expect(await screen.findByLabelText('Order guides')).toBeInTheDocument()
    expect(screen.getByLabelText('Clone guide 3')).toBeInTheDocument()
    expect(screen.queryByLabelText('Not mine')).toBeNull()
    expect((screen.getByRole('combobox', { name: 'Project' }) as HTMLSelectElement).value).toBe(p.id)
  })
})

describe("the project overview's status bar", () => {
  it('reads as a bar across the top: the counts, how far along, and how long is left (V2.12.0)', async () => {
    const { storage } = await mac()
    const p: Project = { id: crypto.randomUUID(), parent_id: null, code: '0009', name: 'Tolerance', colour: '#ff5000', status: 'active', due_date: '2099-01-01', notes: null }
    await storage.save('projects', projectRow(p))
    const exp = (name: string, status: Experiment['status'], code: string): Experiment => ({
      id: crypto.randomUUID(), project_id: p.id, code, name, status, planned_date: null, protocol_template_id: null, notes: null, results: '', settings: {},
    })
    await storage.save('experiments', experimentRow(exp('One', 'done', '0009-0001')))
    await storage.save('experiments', experimentRow(exp('Two', 'planned', '0009-0002')))
    await storage.save('experiments', experimentRow(exp('Three', 'planned', '0009-0003')))
    app(storage, `/projects/${p.id}`)

    const bar = await screen.findByRole('img', { name: '1 of 3 experiments done' })
    expect(bar).toBeInTheDocument()
    // The counts live in the bar, and the lists are grouped into two regions
    // rather than scattered over seven boxes.
    expect(await screen.findByRole('heading', { name: 'In this project' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Recent activity' })).toBeInTheDocument()
    expect(screen.getByText('Protocols used')).toBeInTheDocument()
    expect(screen.getByText('Sub-projects')).toBeInTheDocument()
  })
})
