import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { newModule } from '../../src/domain/modules'
import { newProtocol, versionRow } from '../../src/domain/protocols'
import { LabBookPage } from '../../src/pages/Placeholders'
import { ProtocolPage } from '../../src/protocols/ProtocolPages'
import { RunPage } from '../../src/runs/RunPage'
import { TimerBar } from '../../src/runs/TimerBar'
import { LocalCache } from '../../src/storage/cache'
import { FolderStore } from '../../src/storage/folder/folderStore'
import { Storage } from '../../src/storage/storage'
import { StorageProvider } from '../../src/storage/StorageProvider'
import { MemoryRemote } from '../../src/storage/sync/memoryRemote'
import { FakeDirHandle, FakeDisk, memoryHandleStore } from '../fakes/fakeFs'

// Experiment mode end to end: run on the phone, lab book lands in the Mac folder.

let n = 0
const ROOT = 'iCloud/Axolotl'

const protocol = () => ({
  ...newProtocol('Sorbitol sync', null),
  locked: true,
  modules: [{ ...newModule('text'), body: 'Spin 5 min' }, { ...newModule('timer'), label: 'Sorbitol', seconds: 600 }, { ...newModule('checklist'), items: ['Label flasks'] }],
})

async function phone(remote: MemoryRemote) {
  const folder = new FolderStore(memoryHandleStore(), { supported: false, picker: async () => Promise.reject(new Error()) })
  const storage = new Storage(await LocalCache.open(`run-phone-${n++}`), folder, remote)
  await storage.start()
  return storage
}

async function mac(remote: MemoryRemote) {
  const disk = new FakeDisk()
  disk.mkdir(ROOT)
  const folder = new FolderStore(memoryHandleStore(), { supported: true, picker: async () => new FakeDirHandle(disk, ROOT), newId: () => 'lab' })
  const storage = new Storage(await LocalCache.open(`run-mac-${n++}`), folder, remote)
  await folder.connect()
  await storage.onFolderConnected()
  return { storage, disk }
}

function app(storage: Storage, path: string) {
  return render(
    <StorageProvider storage={storage}>
      <MemoryRouter initialEntries={[path]}>
        <TimerBar />
        <Routes>
          <Route path="/protocols/:templateId" element={<ProtocolPage />} />
          <Route path="/runs/:id" element={<RunPage />} />
          <Route path="/book" element={<LabBookPage />} />
        </Routes>
      </MemoryRouter>
    </StorageProvider>,
  )
}

beforeEach(() => {
  vi.spyOn(window, 'confirm').mockReturnValue(true)
})

it('a run on the phone: steps, timer, deviation, finish, and the Mac writes it to the lab book', async () => {
  const remote = new MemoryRemote()
  const v = protocol()
  await remote.upsert('protocol_versions', versionRow(v))
  const p = await phone(remote)
  await p.syncNow()
  const user = userEvent.setup()
  // The buttons rest while something is being saved, and a press then is lost.
  const press = async (name: string) => {
    await waitFor(() => expect(screen.getByRole('button', { name })).toBeEnabled())
    await user.click(screen.getByRole('button', { name }))
  }
  app(p, `/protocols/${v.template_id}`)

  await user.click(await screen.findByRole('button', { name: 'Run v1' }))
  expect(await screen.findByRole('heading', { name: 'Step 1 of 3' })).toBeInTheDocument()
  expect(screen.getAllByText('Spin 5 min').length).toBeGreaterThan(0)

  await user.click(screen.getByRole('button', { name: 'Deviation' }))
  await user.type(screen.getByLabelText('What did you do differently?'), 'Spun 6 min')
  await user.click(screen.getByRole('button', { name: 'Save deviation' }))
  await screen.findByText('Spun 6 min')

  await press('✓ Done')
  expect(await screen.findByRole('heading', { name: 'Step 2 of 3' })).toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'Start timer' }))
  // the timer shows in the status bar on every screen
  expect(await screen.findByRole('status', { name: 'Running timers' })).toHaveTextContent(/Sorbitol\s*(10:00|9:5\d)/)
  await press('✓ Done')

  await screen.findByRole('heading', { name: 'Step 3 of 3' })
  await user.click(screen.getByLabelText('Label flasks'))
  await press('✓ Done')
  await press('Finish run')
  expect(await screen.findByText('finished')).toBeInTheDocument()
  // finishing stops the timer
  await waitFor(() => expect(screen.queryByRole('status', { name: 'Running timers' })).toBeNull())

  // The Mac pulls it and writes the lab book file: frozen protocol + every entry.
  await p.syncNow()
  const m = await mac(remote)
  await m.storage.syncNow()
  const dir = m.disk.lookup(`${ROOT}/lab-book/runs`) as { children: Map<string, unknown> }
  const [file] = [...dir.children.keys()]
  const book = JSON.parse(m.disk.read(`${ROOT}/lab-book/runs/${file}`)!)
  expect(book.run.status).toBe('finished')
  expect(book.run.protocol_snapshot.name).toBe('Sorbitol sync')
  expect(book.entries.map((e: { kind: string }) => e.kind)).toEqual(['deviation', 'step_done', 'timer', 'step_done', 'value', 'step_done', 'timer'])
})
