import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { today } from '../../src/domain/calendar'
import { TodayPage } from '../../src/pages/TodayPage'
import { ProtocolsPage } from '../../src/protocols/ProtocolPages'
import { LocalCache } from '../../src/storage/cache'
import { FolderStore } from '../../src/storage/folder/folderStore'
import { Storage } from '../../src/storage/storage'
import { StorageProvider } from '../../src/storage/StorageProvider'
import { MemoryRemote } from '../../src/storage/sync/memoryRemote'
import { FakeDirHandle, FakeDisk, memoryHandleStore } from '../fakes/fakeFs'
import { quietSync } from '../fakes/quietSync'

// The step 5-1 polish: what still counts as planned, and finding a protocol
// in a library that has grown.

let n = 0
const ROOT = 'iCloud/Axolotl'

async function mac() {
  const disk = new FakeDisk()
  disk.mkdir(ROOT)
  const folder = new FolderStore(memoryHandleStore(), { supported: true, picker: async () => new FakeDirHandle(disk, ROOT), newId: () => 'lab' })
  const storage = new Storage(await LocalCache.open(`ui-51-${n++}`), folder, new MemoryRemote())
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

describe("today's count", () => {
  it('leaves out an experiment that is finished, but still lists it', async () => {
    const storage = await mac()
    const day = today()
    await storage.save('projects', { id: 'p1', code: '0001', name: 'Knock-outs', status: 'active', colour: '#00a9cc', parent_id: null })
    await storage.save('experiments', { id: 'x1', project_id: 'p1', code: '0001-0000-0001', name: 'Sync 3D7', status: 'planned', planned_date: day })
    await storage.save('experiments', { id: 'x2', project_id: 'p1', code: '0001-0000-0002', name: 'Transfect', status: 'done', planned_date: day })
    app(storage, '/')

    expect(await screen.findByText('Sync 3D7')).toBeInTheDocument()
    expect(screen.getByText('Transfect')).toBeInTheDocument()
    expect(screen.getByText('1 planned')).toBeInTheDocument()
  })
})

describe('the protocol library', () => {
  it('searches, filters to what can be run, and sorts', async () => {
    const storage = await mac()
    const user = userEvent.setup()
    const version = (id: string, name: string, locked: boolean, folder: string | null, steps: number) => ({
      id,
      template_id: id,
      version_no: 1,
      name,
      folder,
      tags: [],
      locked,
      schema_version: 1,
      modules: Array.from({ length: steps }, (_, i) => ({ id: `${id}-${i}`, type: 'text', body: '' })),
    })
    await storage.save('protocol_versions', version('a', 'Sorbitol sync', true, 'Culture', 2))
    await storage.save('protocol_versions', version('b', 'Gibson assembly', false, 'Cloning', 6))
    app(storage, '/protocols')

    expect(await screen.findByText('Sorbitol sync')).toBeInTheDocument()

    await user.type(screen.getByLabelText('Search protocols'), 'gibson')
    expect(screen.queryByText('Sorbitol sync')).toBeNull()
    expect(screen.getByText('Gibson assembly')).toBeInTheDocument()
    await user.clear(screen.getByLabelText('Search protocols'))

    await user.selectOptions(screen.getByLabelText('Show'), 'ready')
    expect(screen.getByText('Sorbitol sync')).toBeInTheDocument()
    expect(screen.queryByText('Gibson assembly')).toBeNull()

    await user.selectOptions(screen.getByLabelText('Show'), 'all')
    await user.selectOptions(screen.getByLabelText('Sort protocols'), 'steps')
    const names = screen.getAllByRole('link').map((a) => a.textContent ?? '')
    expect(names[0]).toContain('Gibson assembly')
  })
})
