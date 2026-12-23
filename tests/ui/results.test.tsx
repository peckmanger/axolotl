import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Link, MemoryRouter, Route, Routes } from 'react-router-dom'
import { ExperimentPage } from '../../src/projects/ProjectsPages'
import { LocalCache } from '../../src/storage/cache'
import { FolderStore } from '../../src/storage/folder/folderStore'
import { Storage } from '../../src/storage/storage'
import { StorageProvider } from '../../src/storage/StorageProvider'
import { MemoryRemote } from '../../src/storage/sync/memoryRemote'
import { FakeDirHandle, FakeDisk, memoryHandleStore } from '../fakes/fakeFs'
import { quietSync } from '../fakes/quietSync'

// The write-up on an experiment saves itself: once per change, never over
// something else that changed meanwhile, and never into another experiment.

let n = 0
const experiment = (id: string, results = '') => ({ id, project_id: 'p1', code: `0001-0000-000${id.slice(1)}`, name: `Experiment ${id}`, status: 'planned', planned_date: null, protocol_template_id: null, notes: null, results, settings: {} })

async function open() {
  const disk = new FakeDisk()
  disk.mkdir('Lab')
  const folder = new FolderStore(memoryHandleStore(), { supported: true, picker: async () => new FakeDirHandle(disk, 'Lab'), newId: () => 'lab' })
  const storage = new Storage(await LocalCache.open(`ui-results-${n++}`), folder, new MemoryRemote())
  await folder.connect()
  await quietSync(storage)
  await storage.save('projects', { id: 'p1', code: '0001', name: 'Knock-outs', status: 'active', colour: '#00a9cc', parent_id: null })
  await storage.save('experiments', experiment('x1'))
  await storage.save('experiments', experiment('x2'))
  const view = render(
    <StorageProvider storage={storage}>
      <MemoryRouter initialEntries={['/experiments/x1']}>
        <Link to="/experiments/x2">the other one</Link>
        <Routes>
          <Route path="/experiments/:id" element={<ExperimentPage />} />
        </Routes>
      </MemoryRouter>
    </StorageProvider>,
  )
  const user = userEvent.setup()
  const box = async () => {
    await screen.findByRole('heading', { name: 'Results', level: 2 })
    const section = document.querySelector('[aria-labelledby="s-results"]')!
    const markdown = [...section.querySelectorAll('button')].find((b) => b.textContent === 'Markdown')
    if (markdown) await user.click(markdown)
    return section.querySelector('textarea')!
  }
  const stored = async (id: string) => (await storage.cache.get('experiments', id))!.data
  return { storage, view, user, box, stored }
}

const settle = () => new Promise((r) => setTimeout(r, 900))

describe('the write-up', () => {
  it('is saved once per change, not over and over', async () => {
    const { storage, user, box, stored } = await open()
    await user.type(await box(), 'Bands')
    const save = vi.spyOn(storage, 'save')
    await waitFor(async () => expect((await stored('x1')).results).toBe('Bands'))
    await settle()
    expect(save).toHaveBeenCalledTimes(1)
  })

  it('does not undo another change made while it waits', async () => {
    const { storage, user, box, stored } = await open()
    await user.type(await box(), 'Bands')
    await storage.save('experiments', { ...(await stored('x1')), id: 'x1', name: 'Renamed' })
    await settle()
    expect(await stored('x1')).toMatchObject({ name: 'Renamed', results: 'Bands' })
  })

  it('stays with its own experiment when another is opened', async () => {
    const { user, box, stored } = await open()
    await user.type(await box(), 'Bands')
    await user.click(screen.getByText('the other one'))
    await screen.findAllByText(/Experiment x2/)
    expect(await box()).toHaveValue('')
    await settle()
    expect((await stored('x1')).results).toBe('Bands')
    expect((await stored('x2')).results).toBe('')
  })
})
