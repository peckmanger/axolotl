import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { ExperimentPage } from '../../src/projects/ProjectsPages'
import { LocalCache } from '../../src/storage/cache'
import { FolderStore } from '../../src/storage/folder/folderStore'
import { Storage } from '../../src/storage/storage'
import { StorageProvider } from '../../src/storage/StorageProvider'
import { MemoryRemote } from '../../src/storage/sync/memoryRemote'
import { FakeDirHandle, FakeDisk, memoryHandleStore } from '../fakes/fakeFs'
import { quietSync } from '../fakes/quietSync'

// Attaching a blot on the Mac, and what the phone sees of it.

let n = 0
const ROOT = 'iCloud/Axolotl'

async function withStorage(supported: boolean, remote = new MemoryRemote()) {
  const disk = new FakeDisk()
  disk.mkdir(ROOT)
  const folder = new FolderStore(memoryHandleStore(), {
    supported,
    picker: async () => (supported ? new FakeDirHandle(disk, ROOT) : Promise.reject(new Error())),
    newId: () => 'lab',
  })
  const storage = new Storage(await LocalCache.open(`ui-att-${n++}`), folder, remote)
  if (supported) await folder.connect()
  else await storage.start()
  const sync = await quietSync(storage)
  if (supported) {
    await storage.save('projects', { id: 'p1', code: '0001', name: 'Knock-outs', status: 'active', colour: '#00a9cc', parent_id: null })
    await storage.save('experiments', { id: 'x1', project_id: 'p1', code: '0001-0000-0002', name: 'Sorbitol sync', status: 'planned', planned_date: '2026-12-01' })
  } else {
    await sync()
  }
  return { storage, disk, remote, sync }
}

function app(storage: Storage) {
  return render(
    <StorageProvider storage={storage}>
      <MemoryRouter initialEntries={['/experiments/x1']}>
        <Routes>
          <Route path="/experiments/:id" element={<ExperimentPage />} />
        </Routes>
      </MemoryRouter>
    </StorageProvider>,
  )
}

const blot = () => new File([new Uint8Array([137, 80, 78, 71, 9])], 'Blot raw.PNG', { type: 'image/png' })

beforeEach(() => {
  vi.spyOn(window, 'confirm').mockReturnValue(true)
})

describe('attachments', () => {
  it('a file is renamed, kept in the folder, and can be marked up', async () => {
    const { storage, disk } = await withStorage(true)
    const user = userEvent.setup()
    app(storage)

    await user.upload(await screen.findByLabelText('Add files'), blot())

    const name = '0001-0000-0002-20261201-001-blot-raw.png'
    await screen.findByText(name)
    await waitFor(() => expect(disk.bytesOf(`${ROOT}/attachments/files/${name}`)).toEqual(new Uint8Array([137, 80, 78, 71, 9])))
    // Guessed from the name, and the record is in the folder too.
    expect(screen.getByText(/Western blot · 1 KB · was Blot raw.PNG/)).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Open' }))
    // A blot offers lanes, bands and a ladder; a lane is placed with a click.
    await user.click(await screen.findByRole('button', { name: 'Lane' }))
    fireEvent.pointerDown(screen.getByRole('presentation'), { clientX: 10, clientY: 10 })
    const label = await screen.findByLabelText('Lane label')
    expect(label).toHaveValue('Lane 1')
    await user.clear(label)
    await user.type(label, '3D7 lysate')
    await user.tab()

    await waitFor(() => expect(screen.getByText(/1 mark/)).toBeInTheDocument())
    // "1 mark" shows as soon as the lane is placed, before the new label has
    // been written to the folder, so wait for the file itself to have it.
    const [file] = [...((disk.lookup(`${ROOT}/attachments`) as { children: Map<string, unknown> }).children.keys() as Iterable<string>)].filter((f) => f.endsWith('.json'))
    await waitFor(() =>
      expect(JSON.parse(disk.read(`${ROOT}/attachments/${file}`)!)).toMatchObject({ kind: 'blot', file_name: name, marks: [{ type: 'lane', text: '3D7 lysate' }] }),
    )
  })

  it('attachments never reach the cloud; the phone says they are on the desktop', async () => {
    const remote = new MemoryRemote()
    const mac = await withStorage(true, remote)
    const user = userEvent.setup()
    const macView = app(mac.storage)
    await user.upload(await screen.findByLabelText('Add files'), blot())
    await screen.findByText('0001-0000-0002-20261201-001-blot-raw.png')
    await mac.sync()
    macView.unmount()

    const phone = await withStorage(false, remote)
    await phone.sync()
    app(phone.storage)

    // Nothing about the file was sent: not the image, not its record.
    expect(remote.tables.get('attachments')?.size ?? 0).toBe(0)
    expect(await screen.findByText(/Images and documents stay on your/)).toBeInTheDocument()
    expect(screen.queryByText('0001-0000-0002-20261201-001-blot-raw.png')).toBeNull()
    expect(screen.queryByLabelText('Add files')).toBeNull()
  })
})
