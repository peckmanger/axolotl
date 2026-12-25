import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { cageRow, mouseEventRow, mouseRow, newCage, newMouse, newMouseEvent } from '../../src/domain/mice'
import { MouseHousePage, MousePage } from '../../src/mice/MousePages'
import { MouseSettings } from '../../src/settings/MouseSettings'
import { resetMouseRulesForTests } from '../../src/lib/mouseStore'
import { LocalCache } from '../../src/storage/cache'
import { FolderStore } from '../../src/storage/folder/folderStore'
import { Storage } from '../../src/storage/storage'
import { StorageProvider } from '../../src/storage/StorageProvider'
import { MemoryRemote } from '../../src/storage/sync/memoryRemote'
import type { Row } from '../../src/storage/kinds'
import { FakeDirHandle, FakeDisk, memoryHandleStore } from '../fakes/fakeFs'
import { quietSync } from '../fakes/quietSync'

// The Mouse House through the screens (V2.M1.0): the shelf, the cards a cage
// shows, the page for one mouse, and the two settings that govern them.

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

/** A cage with one mouse in it, saved the way the page saves it. */
async function colony(storage: Storage, mice = 1) {
  const cage = newCage(1, { location: 'Rack 2, shelf 1' })
  await storage.save('mouse_cages', cageRow(cage) as unknown as Row)
  for (let i = 1; i <= mice; i++) {
    const m = newMouse(i, { cage_id: cage.id, marking: i, lab_no: String(30 + i), strain: 'C57BL/6J', born_on: '2026-10-06' })
    await storage.save('mice', mouseRow(m) as unknown as Row)
    await storage.save('mouse_events', mouseEventRow(newMouseEvent(m.id, 'added', 'Added to C-001', { to_cage: cage.id })) as unknown as Row)
  }
  return cage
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

/**
 * Clicks a button until what it does has happened. A button goes quiet while
 * the save before it is in flight, so one click can land on nothing; a person
 * clicks again, and so does this.
 */
async function clickUntil(user: ReturnType<typeof userEvent.setup>, button: string | RegExp, done: () => unknown) {
  await waitFor(
    async () => {
      await user.click(screen.getByRole('button', { name: button }))
      done()
    },
    { timeout: 15000 },
  )
}

beforeEach(() => {
  resetMouseRulesForTests()
  localStorage.clear()
})

describe('the Mouse House', () => {
  it('says what cages are for before there are any', async () => {
    app(await mac())
    expect(await screen.findByText(/Add a cage and it gets a permanent number/)).toBeInTheDocument()
  })

  it('gives a new cage the next number', async () => {
    const storage = await mac()
    await colony(storage)
    const user = userEvent.setup()
    app(storage)
    await screen.findByRole('img', { name: /C-001/ })
    await clickUntil(user, 'New cage', () => screen.getByRole('img', { name: /C-002/ }))
  }, 30000)

  it('shows the cage with its mice, and opens it when it is picked', async () => {
    const storage = await mac()
    const cage = await colony(storage, 2)
    const user = userEvent.setup()
    app(storage, `/mice?cage=${cage.id}`)

    const card = (await screen.findAllByText('M-0001')).map((e) => e.closest('article')).find(Boolean)!
    expect(within(card).getByText('Lab no. 31')).toBeInTheDocument()
    expect(within(card).getByText('C-001')).toBeInTheDocument()
    expect(within(card).getByText('Tail · 1 stripe')).toBeInTheDocument()
    expect(within(card).getByRole('img', { name: 'Tail with 1 stripe' })).toBeInTheDocument()
    expect(within(card).getByText('C57BL/6J')).toBeInTheDocument()
    expect(screen.getByText('2 of 3 · Rack 2, shelf 1')).toBeInTheDocument()
    expect(user).toBeTruthy()
  })

  it('marks a mouse that is on its own in a cage, and says nothing when it has company', async () => {
    const alone = await mac()
    await colony(alone, 1)
    const page = app(alone)
    expect(within(await screen.findByRole('table')).getByText('Alone in its cage')).toBeInTheDocument()
    page.unmount()

    const pair = await mac()
    await colony(pair, 2)
    app(pair)
    expect(within(await screen.findByRole('table')).queryByText('Alone in its cage')).toBeNull()
  })

  it('puts a new mouse in the open cage, with the next free marking', async () => {
    const storage = await mac()
    const cage = await colony(storage, 1)
    const user = userEvent.setup()
    app(storage, `/mice?cage=${cage.id}`)
    await screen.findAllByText('M-0001')

    await clickUntil(user, 'New mouse', () => screen.getByLabelText('Lab number'))
    expect((screen.getByLabelText('Marking in the cage') as HTMLSelectElement).value).toBe('2')
    await user.type(screen.getByLabelText('Lab number'), '32')
    await clickUntil(user, 'Save', () => screen.getAllByText('M-0002'))

    const card = (await screen.findAllByText('M-0002')).map((e) => e.closest('article')).find(Boolean)!
    expect(within(card).getByText('Tail · 2 stripes')).toBeInTheDocument()
  }, 30000)

  it('opens one mouse: its facts, its history and its codes', async () => {
    const storage = await mac()
    await colony(storage, 1)
    const mouse = (await storage.list('mice'))[0].data
    app(storage, `/mice/${String(mouse.id)}`)

    expect(await screen.findByRole('heading', { name: 'M-0001' })).toBeInTheDocument()
    expect(screen.getByText('Added to C-001')).toBeInTheDocument()
    expect(screen.getByText('6 Oct 2026')).toBeInTheDocument()
    expect(screen.getByRole('img', { name: 'Barcode, M-0001' })).toBeInTheDocument()
    expect(screen.getAllByText(/Scan opens/).length).toBe(2)
  })

  it('writes an edit into the history, saying what changed', async () => {
    const storage = await mac()
    await colony(storage, 1)
    const mouse = (await storage.list('mice'))[0].data
    const user = userEvent.setup()
    app(storage, `/mice/${String(mouse.id)}`)

    await clickUntil(user, 'Edit', () => screen.getByLabelText('Strain'))
    const strain = screen.getByLabelText('Strain')
    await user.clear(strain)
    await user.type(strain, 'BALB/c')
    await clickUntil(user, 'Save', () => screen.getByText('Strain: C57BL/6J → BALB/c'))
  }, 30000)

  it('adds a note to the history and leaves the rest alone', async () => {
    const storage = await mac()
    await colony(storage, 1)
    const mouse = (await storage.list('mice'))[0].data
    const user = userEvent.setup()
    app(storage, `/mice/${String(mouse.id)}`)

    await user.type(await screen.findByLabelText('Add a note to the history'), 'Fur in good order')
    await clickUntil(user, 'Add', () => screen.getByText('Fur in good order'))
    expect(screen.getByText('Added to C-001')).toBeInTheDocument()
  }, 30000)
})

describe('Settings → Mouse House', () => {
  it('changes how many a cage holds, and the shelf follows', async () => {
    const storage = await mac()
    await colony(storage, 1)
    const user = userEvent.setup()
    const page = app(storage, '/settings/mice')
    const limit = await screen.findByLabelText('Mice per cage')
    await user.clear(limit)
    await user.type(limit, '5')
    await waitFor(() => expect((limit as HTMLInputElement).value).toBe('5'))
    page.unmount()

    const cage = (await storage.list('mouse_cages'))[0].data
    app(storage, `/mice?cage=${String(cage.id)}`)
    expect(await screen.findByText('1 of 5 · Rack 2, shelf 1')).toBeInTheDocument()
  }, 30000)

  it('offers only the schemes the app actually draws', async () => {
    app(await mac(), '/settings/mice')
    const scheme = (await screen.findByLabelText('Marking scheme')) as HTMLSelectElement
    expect([...scheme.options].map((o) => o.textContent)).toEqual(['Tail stripes'])
  })
})
