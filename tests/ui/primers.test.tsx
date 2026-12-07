import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { newPlasmid, newPrimer, plasmidRow, primerRow, type Primer } from '../../src/domain/plasmids'
import { PlasmidPage, PlasmidsPage } from '../../src/plasmids/PlasmidsPages'
import { PrimerPage, PrimersPage } from '../../src/plasmids/PrimersPages'
import { LocalCache } from '../../src/storage/cache'
import { FolderStore } from '../../src/storage/folder/folderStore'
import { Storage } from '../../src/storage/storage'
import { StorageProvider } from '../../src/storage/StorageProvider'
import { MemoryRemote } from '../../src/storage/sync/memoryRemote'
import { snapgeneUpload } from '../fakes/dnaFile'
import { FakeDirHandle, FakeDisk, memoryHandleStore } from '../fakes/fakeFs'
import { quietSync } from '../fakes/quietSync'

// The primer repository: its own list and its own page, with the fields a
// primer actually has, and with where it binds worked out rather than typed.

let n = 0
const ROOT = 'iCloud/Axolotl'

async function mac() {
  const disk = new FakeDisk()
  disk.mkdir(ROOT)
  const folder = new FolderStore(memoryHandleStore(), { supported: true, picker: async () => new FakeDirHandle(disk, ROOT), newId: () => 'lab' })
  const storage = new Storage(await LocalCache.open(`ui-primers-${n++}`), folder, new MemoryRemote())
  await folder.connect()
  await quietSync(storage)
  return { storage }
}

function app(storage: Storage, path: string) {
  return render(
    <StorageProvider storage={storage}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/primers" element={<PrimersPage />} />
          <Route path="/primers/:id" element={<PrimerPage />} />
          <Route path="/plasmids" element={<PlasmidsPage />} />
          <Route path="/plasmids/:id" element={<PlasmidPage />} />
          <Route path="*" element={<p>elsewhere</p>} />
        </Routes>
      </MemoryRouter>
    </StorageProvider>,
  )
}

const saved = async (storage: Storage): Promise<Primer[]> => (await storage.cache.list('primers')).map((r) => r.data as unknown as Primer)

beforeEach(() => {
  localStorage.clear()
  vi.spyOn(window, 'confirm').mockReturnValue(true)
})

describe('the primer repository', () => {
  it('lists primers with their melting temperature, and filters by purpose', async () => {
    const { storage } = await mac()
    await storage.save('primers', primerRow({ ...newPrimer('oSeq'), sequence: 'ACGTACGTAGCTAGCTAGCT', purpose: 'sequencing', location: 'Box B, A3' }))
    await storage.save('primers', primerRow({ ...newPrimer('oPcr'), sequence: 'TTGGCCAATTGGCCAATTGG', purpose: 'pcr' }))
    const user = userEvent.setup()
    app(storage, '/primers')

    expect(await screen.findByRole('cell', { name: 'oSeq' })).toBeInTheDocument()
    expect(screen.getByRole('cell', { name: 'Box B, A3' })).toBeInTheDocument()
    expect(screen.getByRole('row', { name: /oSeq/ })).toHaveTextContent(/5\d\.\d °C/)

    await user.selectOptions(screen.getByLabelText('Purpose'), 'pcr')
    await waitFor(() => expect(screen.queryByRole('cell', { name: 'oSeq' })).not.toBeInTheDocument())
    expect(screen.getByRole('cell', { name: 'oPcr' })).toBeInTheDocument()
  })

  it('a new primer gets a page where the things a primer has are kept', async () => {
    const { storage } = await mac()
    const user = userEvent.setup()
    app(storage, '/primers')

    await user.click(await screen.findByRole('button', { name: 'New primer' }))
    await waitFor(() => expect(screen.getByRole('heading', { level: 1, name: 'New primer' })).toBeInTheDocument())

    await user.clear(screen.getByLabelText('Name'))
    await user.type(screen.getByLabelText('Name'), 'oVK-fwd')
    await user.type(screen.getByLabelText('Sequence'), 'acgtacgtagctagctagct')
    await user.tab()
    expect(screen.getByText(/20 bases/)).toHaveTextContent(/Tm 5\d\.\d °C calculated/)

    await user.selectOptions(screen.getByLabelText('Purpose'), 'cloning')
    await user.type(screen.getByLabelText('Modification'), "5' phosphate")
    await user.type(screen.getByLabelText('Vendor'), 'IDT')
    await user.type(screen.getByLabelText('Stock'), '100')
    await user.type(screen.getByLabelText('Where it is'), 'Freezer 2, box B, A3')
    // A field reports what was typed when it is left, so nothing is lost
    // while an earlier save is still in flight.
    await user.tab()

    await waitFor(async () => {
      const [primer] = await saved(storage)
      expect(primer).toMatchObject({
        name: 'oVK-fwd',
        sequence: 'ACGTACGTAGCTAGCTAGCT',
        purpose: 'cloning',
        modification: "5' phosphate",
        vendor: 'IDT',
        stock_um: 100,
        location: 'Freezer 2, box B, A3',
      })
    })
  })

  it('works out which plasmids it binds, on either strand', async () => {
    const { storage } = await mac()
    // The primer sits at base 7 of this plasmid, and its reverse complement
    // does not appear anywhere else.
    const p = { ...newPlasmid('pTarget'), sequence: `TTTTTT${'GAATTCACGTTGCA'}${'AACC'.repeat(10)}`, length: 60 }
    await storage.save('plasmids', plasmidRow(p))
    const primer = { ...newPrimer('oTarget'), sequence: 'GAATTCACGTTGCA' }
    await storage.save('primers', primerRow(primer))
    app(storage, `/primers/${primer.id}`)

    expect(await screen.findByRole('cell', { name: 'pTarget' })).toBeInTheDocument()
    expect(screen.getByRole('cell', { name: '7' })).toBeInTheDocument()
    expect(screen.getByRole('cell', { name: 'Forward' })).toBeInTheDocument()
  })

  it('says plainly when nothing binds', async () => {
    const { storage } = await mac()
    await storage.save('plasmids', plasmidRow({ ...newPlasmid('pOther'), sequence: 'AAAA'.repeat(20), length: 80 }))
    const primer = { ...newPrimer('oNowhere'), sequence: 'GGGGCCCCGGGGCCCC' }
    await storage.save('primers', primerRow(primer))
    app(storage, `/primers/${primer.id}`)

    expect(await screen.findByText(/Not found in any plasmid/)).toBeInTheDocument()
  })

  it('imports the primers out of a SnapGene file, and skips the ones already in', async () => {
    const { storage } = await mac()
    await storage.save('primers', primerRow({ ...newPrimer('already here'), sequence: 'GTAAAACGACGGCCAGT' }))
    const user = userEvent.setup()
    app(storage, '/primers')

    const file = snapgeneUpload(
      {
        sequence: 'ACGT'.repeat(20),
        primers: [
          { name: 'M13 fwd', sequence: 'GTAAAACGACGGCCAGT' },
          { name: 'oNew', sequence: 'CCCGGGTTTAAACCCGGG', description: 'from the file' },
        ],
      },
      'vector.dna',
    )
    await user.upload(await screen.findByLabelText('Import primers from a file'), file)

    expect(await screen.findByRole('status')).toHaveTextContent('1 primer added, 1 already in the repository.')
    expect((await saved(storage)).map((p) => p.name).sort()).toEqual(['already here', 'oNew'])
  })

  it('is archived from its own page', async () => {
    const { storage } = await mac()
    const primer = { ...newPrimer('oOld'), sequence: 'ACGTACGTAGCTAGCTAGCT' }
    await storage.save('primers', primerRow(primer))
    const user = userEvent.setup()
    app(storage, `/primers/${primer.id}`)

    await user.click(await screen.findByRole('button', { name: 'Archive' }))
    await waitFor(() => expect(screen.getByRole('heading', { level: 1, name: 'Primers' })).toBeInTheDocument())
    expect(screen.queryByRole('cell', { name: 'oOld' })).not.toBeInTheDocument()
    expect((await saved(storage))[0].archived_at).toBeTruthy()
  })

  it('a selection in the plasmid editor becomes a primer in the repository', async () => {
    const { storage } = await mac()
    const p = { ...newPlasmid('pMake'), sequence: 'ACGTTGCA'.repeat(10), length: 80 }
    await storage.save('plasmids', plasmidRow(p))
    const user = userEvent.setup()
    app(storage, `/plasmids/${p.id}`)

    await user.click(await screen.findByRole('tab', { name: /Sequence/ }))
    const lines = document.querySelectorAll('.seq-bases')
    fireEvent.pointerDown(lines[0], { button: 0, clientX: 0 })
    fireEvent.pointerMove(lines[2], { clientX: 0 })
    await screen.findByText('1–61')

    await user.click(screen.getByRole('tab', { name: /Primers/ }))
    await user.click(screen.getByRole('button', { name: 'New forward primer from the selection' }))

    await waitFor(async () => expect(await saved(storage)).toHaveLength(1))
    const [primer] = await saved(storage)
    expect(primer.name).toBe('pMake 1F')
    expect(primer.sequence).toHaveLength(61)
    expect(primer.direction).toBe('fwd')
    // It binds the plasmid it came from, so the editor now lists it.
    expect(await screen.findByRole('cell', { name: 'pMake 1F' })).toBeInTheDocument()
  })
})
