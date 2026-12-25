import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { MouseHousePage, MousePage } from '../../src/mice/MousePages'
import { MouseSettings } from '../../src/settings/MouseSettings'
import { resetMouseRulesForTests } from '../../src/lib/mouseStore'
import { LocalCache } from '../../src/storage/cache'
import { FolderStore } from '../../src/storage/folder/folderStore'
import { Storage } from '../../src/storage/storage'
import { StorageProvider } from '../../src/storage/StorageProvider'
import { MemoryRemote } from '../../src/storage/sync/memoryRemote'
import { FakeDirHandle, FakeDisk, memoryHandleStore } from '../fakes/fakeFs'
import { quietSync } from '../fakes/quietSync'

// The Mouse House through the screens (V2.37.0): a cage and a mouse made on
// the computer, the card the cage shows, and the page for one mouse.

let n = 0
const ROOT = 'iCloud/Axolotl'

async function mac() {
  const disk = new FakeDisk()
  disk.mkdir(ROOT)
  const folder = new FolderStore(memoryHandleStore(), { supported: true, picker: async () => new FakeDirHandle(disk, ROOT), newId: () => 'lab' })
  const storage = new Storage(await LocalCache.open(`ui-mice-${n++}`), folder, new MemoryRemote())
  await folder.connect()
  await quietSync(storage)
  return storage
}

function app(storage: Storage, path = '/mice') {
  return render(
    <StorageProvider storage={storage}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/mice" element={<MouseHousePage />} />
          <Route path="/mice/:id" element={<MousePage />} />
          <Route path="/settings/mice" element={<MouseSettings />} />
          <Route path="*" element={<p>elsewhere</p>} />
        </Routes>
      </MemoryRouter>
    </StorageProvider>,
  )
}

beforeEach(() => {
  resetMouseRulesForTests()
  localStorage.clear()
})

/** A cage with one mouse in it, made the way a person would. */
async function cageWithMouse(storage: Storage, user: ReturnType<typeof userEvent.setup>, labNo = '31') {
  await user.click(await screen.findByRole('button', { name: 'New cage' }))
  // The cage is saved before the button for a mouse is live again.
  await screen.findByRole('img', { name: /C-001/ })
  await user.click(await screen.findByRole('button', { name: 'New mouse' }))
  await user.type(screen.getByLabelText('Lab number'), labNo)
  await user.type(screen.getByLabelText('Strain'), 'C57BL/6J')
  await user.click(screen.getByRole('button', { name: 'Save' }))
  await screen.findAllByText('M-0001')
}

describe('the Mouse House', () => {
  it('says what cages are for before there are any', async () => {
    app(await mac())
    expect(await screen.findByText(/Add a cage and it gets a permanent number/)).toBeInTheDocument()
  })

  it('gives a new cage the next number and opens it', async () => {
    const storage = await mac()
    const user = userEvent.setup()
    app(storage)
    await user.click(await screen.findByRole('button', { name: 'New cage' }))
    expect(await screen.findByRole('img', { name: /C-001/ })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Add a cage' }))
    expect(await screen.findByRole('img', { name: /C-002/ })).toBeInTheDocument()
  })

  it('puts a mouse in the cage and shows its card, marking and all', async () => {
    const storage = await mac()
    const user = userEvent.setup()
    app(storage)
    await cageWithMouse(storage, user)

    const card = (await screen.findAllByText('M-0001')).map((e) => e.closest('article')).find(Boolean)!
    expect(within(card).getByText('Lab no. 31')).toBeInTheDocument()
    expect(within(card).getByText('C-001')).toBeInTheDocument()
    expect(within(card).getByText('Tail · 1 stripe')).toBeInTheDocument()
    expect(within(card).getByRole('img', { name: 'Tail with 1 stripe' })).toBeInTheDocument()
    expect(within(card).getByText('C57BL/6J')).toBeInTheDocument()
  })

  it('marks a mouse that is on its own in a cage, and stops once it has company', async () => {
    const storage = await mac()
    const user = userEvent.setup()
    app(storage)
    await cageWithMouse(storage, user)

    const table = await screen.findByRole('table')
    expect(within(table).getByText('Alone in its cage')).toBeInTheDocument()

    await waitFor(() => expect(screen.getByRole('button', { name: 'New mouse' })).toBeEnabled())
    await user.click(screen.getByRole('button', { name: 'New mouse' }))
    await user.click(await screen.findByRole('button', { name: 'Save' }))
    await screen.findAllByText('M-0002')
    expect(within(await screen.findByRole('table')).queryByText('Alone in its cage')).toBeNull()
  })

  it('gives the second mouse in a cage the next free marking', async () => {
    const storage = await mac()
    const user = userEvent.setup()
    app(storage)
    await cageWithMouse(storage, user)
    await waitFor(() => expect(screen.getByRole('button', { name: 'New mouse' })).toBeEnabled())
    await user.click(screen.getByRole('button', { name: 'New mouse' }))
    expect(((await screen.findByLabelText('Marking in the cage')) as HTMLSelectElement).value).toBe('2')
  })

  it('opens one mouse: its facts, its history and its codes', async () => {
    const storage = await mac()
    const user = userEvent.setup()
    app(storage)
    await cageWithMouse(storage, user)
    await user.click((await screen.findAllByRole('link', { name: 'More info' }))[0])

    expect(await screen.findByRole('heading', { name: 'M-0001' })).toBeInTheDocument()
    expect(screen.getByText('Added to C-001')).toBeInTheDocument()
    expect(screen.getByRole('img', { name: 'Barcode, M-0001' })).toBeInTheDocument()
    expect(screen.getAllByText(/Scan opens/).length).toBeGreaterThan(0)
  })

  it('writes an edit into the history, saying what changed', async () => {
    const storage = await mac()
    const user = userEvent.setup()
    app(storage)
    await cageWithMouse(storage, user)
    await user.click((await screen.findAllByRole('link', { name: 'More info' }))[0])
    await user.click(await screen.findByRole('button', { name: 'Edit' }))
    const strain = screen.getByLabelText('Strain')
    await user.clear(strain)
    await user.type(strain, 'BALB/c')
    await user.click(screen.getByRole('button', { name: 'Save' }))

    expect(await screen.findByText('Strain: C57BL/6J → BALB/c')).toBeInTheDocument()
  })

  it('adds a note to the history and leaves the rest alone', async () => {
    const storage = await mac()
    const user = userEvent.setup()
    app(storage)
    await cageWithMouse(storage, user)
    await user.click((await screen.findAllByRole('link', { name: 'More info' }))[0])
    await user.type(await screen.findByLabelText('Add a note to the history'), 'Fur in good order')
    await user.click(screen.getByRole('button', { name: 'Add' }))

    expect(await screen.findByText('Fur in good order')).toBeInTheDocument()
    expect(screen.getByText('Added to C-001')).toBeInTheDocument()
  })
})

describe('Settings → Mouse House', () => {
  it('changes how many a cage holds, and the shelf follows', async () => {
    const storage = await mac()
    const user = userEvent.setup()
    const page = app(storage, '/settings/mice')
    const limit = await screen.findByLabelText('Mice per cage')
    await user.clear(limit)
    await user.type(limit, '5')
    page.unmount()

    app(storage)
    await user.click(await screen.findByRole('button', { name: 'New cage' }))
    expect(await screen.findByText(/over your limit of 5|Another mouse/)).toBeInTheDocument()
  })

  it('offers only the schemes the app actually draws', async () => {
    const storage = await mac()
    app(storage, '/settings/mice')
    const scheme = (await screen.findByLabelText('Marking scheme')) as HTMLSelectElement
    expect([...scheme.options].map((o) => o.textContent)).toEqual(['Tail stripes'])
  })
})
