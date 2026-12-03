import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { newPlasmid, plasmidRow } from '../../src/domain/plasmids'
import { PlasmidPage, PlasmidsPage } from '../../src/plasmids/PlasmidsPages'
import { LocalCache } from '../../src/storage/cache'
import { FolderStore } from '../../src/storage/folder/folderStore'
import { Storage } from '../../src/storage/storage'
import { StorageProvider } from '../../src/storage/StorageProvider'
import { MemoryRemote } from '../../src/storage/sync/memoryRemote'
import { FakeDirHandle, FakeDisk, memoryHandleStore } from '../fakes/fakeFs'
import { quietSync } from '../fakes/quietSync'

// Step 8 on the Mac: the repository page, a plasmid's map and cut sites, a
// modification site added by residue, and a primer with its melting
// temperature worked out from the sequence.

let n = 0
const ROOT = 'iCloud/Axolotl'

async function mac() {
  const disk = new FakeDisk()
  disk.mkdir(ROOT)
  const folder = new FolderStore(memoryHandleStore(), { supported: true, picker: async () => new FakeDirHandle(disk, ROOT), newId: () => 'lab' })
  const storage = new Storage(await LocalCache.open(`ui-plasmids-${n++}`), folder, new MemoryRemote())
  await folder.connect()
  await quietSync(storage)
  return { storage, disk }
}

function app(storage: Storage, path: string) {
  return render(
    <StorageProvider storage={storage}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/plasmids" element={<PlasmidsPage />} />
          <Route path="/plasmids/:id" element={<PlasmidPage />} />
          <Route path="*" element={<p>elsewhere</p>} />
        </Routes>
      </MemoryRouter>
    </StorageProvider>,
  )
}

const GENBANK = `LOCUS       pGlow                   120 bp ds-DNA     circular SYN 02-DEC-2026
DEFINITION  pGlow test vector.
FEATURES             Location/Qualifiers
     promoter        1..40
                     /label=T7 promoter
     CDS             41..100
                     /label=mCherry
ORIGIN
        1 gaattcacgt acgtacgtac gtacgtacgt acgtacgtac gtacgtacgt acgtacgtac
       61 gtacgtacgt acgtacgtac gtacgtacgt acgtacgtac gtacgtacgt acgtggatcc
//
`

beforeEach(() => {
  vi.spyOn(window, 'confirm').mockReturnValue(true)
})

describe('the repository', () => {
  it('lists plasmids and primers in tabs, and searches both', async () => {
    const { storage } = await mac()
    await storage.save('plasmids', plasmidRow({ ...newPlasmid('pGlow'), selection: 'Amp', length: 4300 }))
    await storage.save('plasmids', plasmidRow({ ...newPlasmid('pDark'), selection: 'Kan' }))
    const user = userEvent.setup()
    app(storage, '/plasmids')

    expect(await screen.findByRole('link', { name: /pGlow/ })).toBeInTheDocument()
    expect(screen.getByText('4.30 kb')).toBeInTheDocument()
    await user.type(screen.getByLabelText('Search'), 'kan')
    await waitFor(() => expect(screen.queryByRole('link', { name: /pGlow/ })).not.toBeInTheDocument())
    expect(screen.getByRole('link', { name: /pDark/ })).toBeInTheDocument()
  })

  it('a new primer gets its melting temperature from its sequence, and is kept', async () => {
    const { storage } = await mac()
    const user = userEvent.setup()
    app(storage, '/plasmids')

    await user.click(await screen.findByRole('tab', { name: /Primers/ }))
    await user.click(screen.getByRole('button', { name: 'New primer' }))
    const panel = screen.getByRole('dialog')
    await user.clear(within(panel).getByLabelText('Name'))
    await user.type(within(panel).getByLabelText('Name'), 'oVK-fwd')
    await user.type(within(panel).getByLabelText('Sequence'), 'acgtacgtagctagctagct')
    expect(within(panel).getByText(/20 bases/)).toHaveTextContent(/Tm 5\d\.\d °C/)
    await user.click(within(panel).getByRole('button', { name: 'Save' }))

    await waitFor(() => expect(screen.getByRole('cell', { name: 'oVK-fwd' })).toBeInTheDocument())
    expect(screen.getByRole('cell', { name: 'ACGTACGTAGCTAGCTAGCT' })).toBeInTheDocument()
    expect(await storage.cache.list('primers')).toHaveLength(1)
  })
})

describe('a plasmid', () => {
  it('takes a pasted GenBank file: sequence, shape, features and cut sites', async () => {
    const { storage } = await mac()
    const p = newPlasmid('pGlow')
    await storage.save('plasmids', plasmidRow(p))
    const user = userEvent.setup()
    app(storage, `/plasmids/${p.id}`)

    expect(await screen.findByRole('heading', { level: 1, name: 'pGlow' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Sequence' }))
    const panel = screen.getByRole('dialog')
    // Typing a 120-base file one key at a time is slow; paste it.
    await user.click(within(panel).getByLabelText('Sequence'))
    await user.paste(GENBANK)
    expect(within(panel).getByText(/120 bases/)).toBeInTheDocument()
    await user.click(within(panel).getByRole('button', { name: 'Save' }))

    // The features came with it, and the map is drawn from them.
    expect(await screen.findByText('T7 promoter')).toBeInTheDocument()
    expect(screen.getByText('mCherry')).toBeInTheDocument()
    expect(screen.getByRole('img', { name: /Map of pGlow, 120 bases/ })).toBeInTheDocument()
    // EcoRI cuts at 1 and BamHI at 115, from the default enzyme set.
    const cuts = screen.getByRole('heading', { name: 'Restriction sites' }).parentElement!.parentElement!
    expect(within(cuts).getByText('EcoRI')).toBeInTheDocument()
    expect(within(cuts).getByText('115')).toBeInTheDocument()
    expect(within(cuts).getByText(/Fragments:/)).toHaveTextContent('114 bp + 6 bp')
  })

  it('a phosphorylation site can be given as a residue of a coding sequence', async () => {
    const { storage } = await mac()
    const p = {
      ...newPlasmid('pGlow'),
      sequence: 'ACGT'.repeat(30),
      length: 120,
      features: [{ id: 'cds1', name: 'mCherry', kind: 'cds' as const, start: 41, end: 100, strand: 1 as const, colour: '#ff6a13', note: null }],
    }
    await storage.save('plasmids', plasmidRow(p))
    const user = userEvent.setup()
    app(storage, `/plasmids/${p.id}`)

    await user.click(await screen.findByRole('button', { name: 'Add a feature' }))
    const panel = screen.getByRole('dialog')
    await user.selectOptions(within(panel).getByLabelText('Kind'), 'phosphorylation')
    await user.selectOptions(within(panel).getByLabelText('In which coding sequence'), 'cds1')
    await user.type(within(panel).getByLabelText('Residue'), '3')
    expect(within(panel).getByText('Residue 3 is bases 47–49.')).toBeInTheDocument()
    await user.click(within(panel).getByRole('button', { name: 'Save' }))

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(screen.getByText(/residue 3 · 47/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Phosphorylation site/ })).toBeInTheDocument()
  })

  it('the enzymes on the map are the ones chosen in the side panel', async () => {
    const { storage } = await mac()
    const p = { ...newPlasmid('pCut'), sequence: `${'AAAA'}GAATTC${'TTTT'}CTGCAG${'GG'}`, length: 22 }
    await storage.save('plasmids', plasmidRow(p))
    const user = userEvent.setup()
    app(storage, `/plasmids/${p.id}`)

    const section = (await screen.findByRole('heading', { name: 'Restriction sites' })).parentElement!.parentElement!
    expect(within(section).getByText('EcoRI')).toBeInTheDocument()
    expect(within(section).queryByText('PstI')).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Choose enzymes' }))
    const panel = screen.getByRole('dialog')
    await user.type(within(panel).getByLabelText('Search'), 'PstI')
    await user.click(within(panel).getByRole('checkbox'))
    await user.click(within(panel).getByRole('button', { name: 'Close' }))
    expect(within(section).getByText('PstI')).toBeInTheDocument()
  })

  it('a dropped GenBank file is kept in the folder and read', async () => {
    const { storage, disk } = await mac()
    const p = newPlasmid('pGlow')
    await storage.save('plasmids', plasmidRow(p))
    const user = userEvent.setup()
    app(storage, `/plasmids/${p.id}`)

    const input = await screen.findByLabelText('Add a map or sequence file')
    await user.upload(input, new File([GENBANK], 'pGlow.gb', { type: 'chemical/seq-na-genbank' }))

    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent(/read 120 bases and 2 features/))
    const kept = disk.files().filter((path) => path.includes('plasmids/files/'))
    expect(kept).toHaveLength(1)
    expect(kept[0]).toMatch(/plasmids\/files\/pglow-\d{8}-[a-z0-9]{4}\.gb$/)
    expect(await screen.findByText('T7 promoter')).toBeInTheDocument()
  })
})
