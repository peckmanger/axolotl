import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { addDays, today, weekOf } from '../../src/domain/calendar'
import { newComponent, newRecipe, recipeRow } from '../../src/domain/recipes'
import { newProtocol, versionRow } from '../../src/domain/protocols'
import { newModule } from '../../src/domain/modules'
import { TodayPage } from '../../src/pages/TodayPage'
import { ProtocolsPage } from '../../src/protocols/ProtocolPages'
import { LocalCache } from '../../src/storage/cache'
import { FolderStore } from '../../src/storage/folder/folderStore'
import { Storage } from '../../src/storage/storage'
import { StorageProvider } from '../../src/storage/StorageProvider'
import { MemoryRemote } from '../../src/storage/sync/memoryRemote'
import { FakeDirHandle, FakeDisk, memoryHandleStore } from '../fakes/fakeFs'
import { quietSync } from '../fakes/quietSync'

// The plan overview (V2.3.0): the bar of views, the done list, the week.


let n = 0
const ROOT = 'iCloud/Axolotl'

async function mac() {
  const disk = new FakeDisk()
  disk.mkdir(ROOT)
  const folder = new FolderStore(memoryHandleStore(), { supported: true, picker: async () => new FakeDirHandle(disk, ROOT), newId: () => 'lab' })
  const storage = new Storage(await LocalCache.open(`ui-plan-${n++}`), folder, new MemoryRemote())
  await folder.connect()
  await quietSync(storage)
  return storage
}

function app(storage: Storage, path: string) {
  return render(
    <StorageProvider storage={storage}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/" element={<TodayPage />} />
          <Route path="/protocols" element={<ProtocolsPage />} />
        </Routes>
      </MemoryRouter>
    </StorageProvider>,
  )
}

describe('the plan overview', () => {
  beforeEach(() => localStorage.removeItem('axolotl:plan'))

  it('keeps an account of what is done today, and switches views from the bar', async () => {
    const storage = await mac()
    const user = userEvent.setup()
    const day = today()
    await storage.save('projects', { id: 'p1', code: '0001', name: 'Knock-outs', status: 'active', colour: '#00a9cc', parent_id: null })
    await storage.save('experiments', { id: 'x1', project_id: 'p1', code: '0001-0000-0001', name: 'Sync 3D7', status: 'planned', planned_date: day })
    await storage.save('tasks', { id: 't1', project_id: 'p1', experiment_ref: null, title: 'Order plates', due: day, done: true, done_at: new Date().toISOString(), notes: null })
    app(storage, '/')

    const done = await screen.findByRole('region', { name: 'Done' })
    expect(await within(done).findByText('Order plates')).toBeInTheDocument()
    expect(within(done).getByText('1 to-do')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Today' })).toHaveAttribute('aria-pressed', 'true')
    // Working on now: the project with something coming up, opening in a tab.
    expect(within(screen.getByRole('region', { name: 'Working on now' })).getByText('Knock-outs')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'This week' }))
    expect(screen.getByRole('button', { name: 'This week' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getAllByText('Sync 3D7')).toHaveLength(1)
    expect(screen.queryByRole('region', { name: 'Done' })).not.toBeInTheDocument()
  })

  it('shows the prep-ahead pane in a week, with what has to be made before it', async () => {
    const storage = await mac()
    const user = userEvent.setup()
    // A day in next week, so the pane has something to work from whichever day
    // the test runs on.
    const week = weekOf(addDays(today(), 7))
    const day = week[2]
    const recipe = newRecipe('Complete medium', { shelf_life_days: 14, components: [newComponent({ name: 'Albumax', stock: 10, final: 0.5, unit: '%' })] })
    await storage.save('recipes', recipeRow(recipe))
    const protocol = {
      ...newProtocol('Invasion', null),
      locked: true,
      modules: [{ ...newModule('reagent', 'm1'), name: 'Complete medium', amount: '10', unit: 'mL', recipeId: recipe.id }],
    }
    await storage.save('protocol_versions', versionRow(protocol))
    await storage.save('projects', { id: 'p2', code: '0002', name: 'Invasion', status: 'active', colour: '#ff6a00', parent_id: null })
    await storage.save('experiments', {
      id: 'x2',
      project_id: 'p2',
      code: '0002-0000-0001',
      name: 'Invasion assay',
      status: 'planned',
      planned_date: day,
      protocol_template_id: protocol.template_id,
      settings: {},
    })
    app(storage, '/')

    await user.click(await screen.findByRole('button', { name: 'Next week' }))
    const prep = await screen.findByRole('region', { name: 'Prep-ahead' })
    expect(within(prep).getByText('To make')).toBeInTheDocument()
    expect(within(prep).getByRole('link', { name: 'Complete medium · 500 mL' })).toBeInTheDocument()
    // Each line can become a to-do, dated by when it has to be done.
    await user.click(within(prep).getByRole('button', { name: 'Add to-do' }))
    await screen.findByText('on your list')
    const tasks = await storage.cache.list('tasks')
    expect(tasks.map((t) => t.data.title)).toEqual(['Make: Complete medium · 500 mL'])
  })
})
