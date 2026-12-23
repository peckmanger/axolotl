import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { boxRow, newBox, newSample, newUnit, sampleRow, unitRow } from '../../src/domain/samples'
import { SamplePage, SamplesPage } from '../../src/samples/SamplesPages'
import { LocalCache } from '../../src/storage/cache'
import { FolderStore } from '../../src/storage/folder/folderStore'
import { Storage } from '../../src/storage/storage'
import { StorageProvider } from '../../src/storage/StorageProvider'
import { MemoryRemote } from '../../src/storage/sync/memoryRemote'
import { FakeDirHandle, FakeDisk, memoryHandleStore } from '../fakes/fakeFs'
import { quietSync } from '../fakes/quietSync'

// V2.13.0: the box as it looks on the bench, the card for the tube you click,
// and the table of every sample.

let n = 0
const ROOT = 'iCloud/Axolotl'

async function mac() {
  const disk = new FakeDisk()
  disk.mkdir(ROOT)
  const folder = new FolderStore(memoryHandleStore(), { supported: true, picker: async () => new FakeDirHandle(disk, ROOT), newId: () => 'lab' })
  const storage = new Storage(await LocalCache.open(`ui-samples-${n++}`), folder, new MemoryRemote())
  await folder.connect()
  await quietSync(storage)
  return storage
}

function app(storage: Storage, path: string) {
  return render(
    <StorageProvider storage={storage}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/samples" element={<SamplesPage />} />
          <Route path="/samples/:id" element={<SamplePage />} />
        </Routes>
      </MemoryRouter>
    </StorageProvider>,
  )
}

async function stocked() {
  const storage = await mac()
  const unit = newUnit('F3')
  const box = newBox(unit, 'Isolates 2026', { rows: 2, cols: 3, place: 'Rack 2' })
  await storage.save('storage_units', unitRow(unit))
  await storage.save('sample_boxes', boxRow(box))
  const ring = newSample(248, 'PF-2026-11 ring stages', { kind: 'parasite', box_id: box.id, position: 'A2', own_ref: 'PF-11' })
  await storage.save('samples', sampleRow(ring))
  await storage.save('samples', sampleRow(newSample(249, 'Spare lysate', { kind: 'protein' })))
  return { storage, box, ring }
}

describe('the boxes', () => {
  it('draw a position for every place in the box, and say what is in it', async () => {
    const { storage } = await stocked()
    app(storage, '/samples')
    const grid = await screen.findByRole('grid', { name: /Isolates 2026, 1 of 6 positions filled/ })
    expect(within(grid).getAllByRole('gridcell')).toHaveLength(6)
    expect(within(grid).getByRole('gridcell', { name: 'A2 · S-0248 PF-2026-11 ring stages' })).toBeInTheDocument()
    expect(within(grid).getByRole('gridcell', { name: 'A1 · empty' })).toBeInTheDocument()
  })

  it('letters the rows, numbers the columns and colours a tube by its kind (V2.13.3)', async () => {
    const { storage } = await stocked()
    app(storage, '/samples')
    const grid = await screen.findByRole('grid', { name: /Isolates 2026/ })
    expect(within(grid).getAllByRole('rowheader').map((h) => h.textContent)).toEqual(['A', 'B'])
    expect(
      within(grid)
        .getAllByRole('columnheader')
        .map((h) => h.textContent)
        .filter(Boolean),
    ).toEqual(['1', '2', '3'])
    const full = within(grid).getByRole('gridcell', { name: /S-0248/ })
    expect(full.getAttribute('style')).toContain('var(--s-parasite)')
    // Only the kinds that are in a box are named under the grids.
    expect(screen.getByText('Parasite')).toBeInTheDocument()
    expect(screen.queryByText('Protein')).not.toBeInTheDocument()
  })

  it('opens the card for the tube you click, with the way to its own page', async () => {
    const { storage } = await stocked()
    const user = userEvent.setup()
    app(storage, '/samples')
    await user.click(await screen.findByRole('gridcell', { name: /S-0248/ }))
    const card = screen.getByRole('complementary', { name: 'Sample S-0248' })
    expect(within(card).getByText('PF-2026-11 ring stages')).toBeInTheDocument()
    expect(within(card).getByText('F3 · Isolates 2026 · A2')).toBeInTheDocument()
    expect(within(card).getByRole('link', { name: 'Open' })).toHaveAttribute('href', expect.stringContaining('/samples/'))
  })

  it('offers an empty position as a new sample, already placed there', async () => {
    const { storage } = await stocked()
    const user = userEvent.setup()
    app(storage, '/samples')
    await user.click(await screen.findByRole('gridcell', { name: 'B3 · empty' }))
    expect(screen.getByRole('dialog', { name: 'New sample in B3' })).toBeInTheDocument()
    // The next number is offered, and it is the one after the highest used.
    expect(screen.getByText('S-0250')).toBeInTheDocument()
  })
})

describe('the table of every sample', () => {
  it('lists them with their place, searches and sorts', async () => {
    const { storage } = await stocked()
    const user = userEvent.setup()
    app(storage, '/samples?tab=all')
    const rows = () => screen.getAllByRole('row').slice(1).map((r) => r.textContent ?? '')
    expect(await screen.findByText('S-0248')).toBeInTheDocument()
    expect(rows()[0]).toContain('S-0248')
    expect(rows()[0]).toContain('F3 · Isolates 2026 · A2')
    expect(rows()[1]).toContain('Not stored yet')

    await user.click(screen.getByRole('button', { name: 'Sort by Name' }))
    expect(rows()[0]).toContain('PF-2026-11')
    await user.type(screen.getByLabelText('Search samples'), 'lysate')
    expect(rows()).toHaveLength(1)
    expect(rows()[0]).toContain('Spare lysate')
  })
})

describe('a sample of its own', () => {
  it('shows its number, where it is, and moves it to another position', async () => {
    const { storage, ring } = await stocked()
    const user = userEvent.setup()
    app(storage, `/samples/${ring.id}`)
    expect(await screen.findByRole('heading', { name: 'PF-2026-11 ring stages' })).toBeInTheDocument()
    expect(screen.getByText('S-0248')).toBeInTheDocument()

    const pos = screen.getByLabelText('Position')
    await user.clear(pos)
    await user.type(pos, 'B1')
    await user.click(screen.getByRole('button', { name: 'Move' }))
    expect(await screen.findByText('F3 · Isolates 2026 · B1')).toBeInTheDocument()
  })

  it('refuses a position that is outside the box or already taken', async () => {
    const { storage, ring } = await stocked()
    const user = userEvent.setup()
    app(storage, `/samples/${ring.id}`)
    const pos = await screen.findByLabelText('Position')
    await user.clear(pos)
    await user.type(pos, 'Z9')
    expect(await screen.findByText(/This box is 2 × 3/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Move' })).toBeDisabled()
  })
})

describe('a tube at the bench (V2.15.0, V2.16.0)', () => {
  it('counts a thaw when it is taken out, and writes the history', async () => {
    const { storage, ring } = await stocked()
    const user = userEvent.setup()
    app(storage, `/samples/${ring.id}`)
    await user.click(await screen.findByRole('button', { name: 'Take it out' }))
    expect(await screen.findByText('thawed 1 time')).toBeInTheDocument()
    const history = await screen.findByRole('heading', { name: 'History' })
    expect(within(history.closest('section') as HTMLElement).getByText(/Taken out of/)).toBeInTheDocument()
  })

  it('saves a concentration and an access note, and lists them on the tube', async () => {
    const { storage, ring } = await stocked()
    const user = userEvent.setup()
    app(storage, `/samples/${ring.id}`)
    await user.type(await screen.findByLabelText('Concentration (ng/µL)'), '184.5')
    await user.type(screen.getByLabelText('A260/280'), '1.86')
    await user.type(screen.getByLabelText('Access note'), 'ask Paul first')
    await user.click(screen.getByRole('button', { name: 'Save' }))
    expect(await screen.findByText(/184.5 ng\/µL/)).toBeInTheDocument()
    expect(screen.getByText('ask Paul first')).toBeInTheDocument()
  })

  it('splits into aliquots that point back at the tube they came from', async () => {
    const { storage, ring } = await stocked()
    const user = userEvent.setup()
    app(storage, `/samples/${ring.id}`)
    const count = await screen.findByLabelText('How many aliquots')
    await user.clear(count)
    await user.type(count, '3')
    await user.click(screen.getByRole('button', { name: 'Split into aliquots' }))
    expect(await screen.findByText(/aliquot 3/)).toBeInTheDocument()
    const family = screen.getByRole('heading', { name: 'Where it came from' })
    const rows = within(family.closest('section') as HTMLElement).getAllByText(/aliquot/)
    expect(rows).toHaveLength(3)
    // The save is still finishing when the aliquots appear; end after it does.
    await waitFor(() => expect(screen.getByRole('button', { name: 'Split into aliquots' })).toBeEnabled())
  })
})
