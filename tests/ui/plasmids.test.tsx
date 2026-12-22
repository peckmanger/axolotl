import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { newPlasmid, newPrimer, plasmidRow, primerRow } from '../../src/domain/plasmids'
import { PlasmidPage, PlasmidsPage } from '../../src/plasmids/PlasmidsPages'
import { PrimerPage, PrimersPage } from '../../src/plasmids/PrimersPages'
import { ArchiveScreen } from '../../src/settings/ArchiveScreen'
import { LocalCache } from '../../src/storage/cache'
import { FolderStore } from '../../src/storage/folder/folderStore'
import { Storage } from '../../src/storage/storage'
import { StorageProvider } from '../../src/storage/StorageProvider'
import { MemoryRemote } from '../../src/storage/sync/memoryRemote'
import { snapgeneUpload } from '../fakes/dnaFile'
import { FakeDirHandle, FakeDisk, memoryHandleStore } from '../fakes/fakeFs'
import { quietSync } from '../fakes/quietSync'

// Step 9.1 on the Mac: the plasmid editor. A SnapGene file is imported, the
// bases are on the page with the features over them, a selection becomes a
// feature, the enzyme tables come from the repository, and a plasmid is
// archived before it can ever be deleted.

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
          <Route path="/primers" element={<PrimersPage />} />
          <Route path="/primers/:id" element={<PrimerPage />} />
          <Route path="/archive" element={<ArchiveScreen />} />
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
  localStorage.clear()
  vi.spyOn(window, 'confirm').mockReturnValue(true)
})

describe('the repository', () => {
  it('lists plasmids and searches them', async () => {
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

  it('imports a SnapGene .dna file: the entry, its features and its primers', async () => {
    const { storage, disk } = await mac()
    const user = userEvent.setup()
    app(storage, '/plasmids')

    await user.upload(
      await screen.findByLabelText('Import plasmid files'),
      snapgeneUpload(
        {
          name: 'pSnap',
          sequence: `GAATTC${'ACGT'.repeat(24)}GGATCC`,
          features: [
            { name: 'AmpR', type: 'CDS', range: '10-60', colour: '#ccffcc' },
            { name: 'T7 promoter', type: 'promoter', range: '70-90', strand: -1 },
          ],
          primers: [{ name: 'oSnap-fwd', sequence: 'GAATTCACGTACGTACGTAC' }],
        },
        'pSnap.dna',
      ),
    )

    // One file imported opens the plasmid it made.
    expect(await screen.findByRole('heading', { level: 1, name: 'pSnap' })).toBeInTheDocument()
    const plasmids = (await storage.cache.list('plasmids')).map((r) => r.data as unknown as { name: string; sequence: string; circular: boolean; features: unknown[] })
    expect(plasmids).toHaveLength(1)
    expect(plasmids[0].sequence).toHaveLength(108)
    expect(plasmids[0].circular).toBe(true)
    expect(plasmids[0].features).toHaveLength(2)
    // The primer in the file joined the primer repository.
    const primers = (await storage.cache.list('primers')).map((r) => r.data as unknown as { name: string })
    expect(primers.map((p) => p.name)).toEqual(['oSnap-fwd'])
    // The file itself is kept in the folder, untouched.
    expect(disk.files().filter((path) => path.includes('plasmids/files/'))).toHaveLength(1)
  })
})

describe('the editor', () => {
  it('takes a pasted GenBank file, then shows its features and cut sites on their tabs', async () => {
    const { storage } = await mac()
    const p = newPlasmid('pGlow')
    await storage.save('plasmids', plasmidRow(p))
    const user = userEvent.setup()
    app(storage, `/plasmids/${p.id}`)

    expect(await screen.findByRole('heading', { level: 1, name: 'pGlow' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Paste sequence' }))
    const panel = screen.getByRole('dialog')
    // Typing a 120-base file one key at a time is slow; paste it.
    await user.click(within(panel).getByLabelText('Sequence'))
    await user.paste(GENBANK)
    expect(within(panel).getByText(/120 bases/)).toBeInTheDocument()
    await user.click(within(panel).getByRole('button', { name: 'Save' }))

    // The map is drawn from what came with the file.
    expect(await screen.findByRole('img', { name: /Map of pGlow, 120 bases/ })).toBeInTheDocument()

    await user.click(screen.getByRole('tab', { name: /Features/ }))
    expect(screen.getByRole('cell', { name: /T7 promoter/ })).toBeInTheDocument()
    expect(screen.getByRole('cell', { name: /mCherry/ })).toBeInTheDocument()

    // EcoRI cuts at 1 and BamHI at 115, from the starting enzyme set.
    await user.click(screen.getByRole('tab', { name: /Enzymes/ }))
    expect(screen.getByRole('cell', { name: 'EcoRI' })).toBeInTheDocument()
    expect(screen.getByRole('cell', { name: '115' })).toBeInTheDocument()
    expect(screen.getByText(/Fragments:/)).toHaveTextContent('114 bp + 6 bp')
  })

  it('shows the bases, and a selection becomes a feature', async () => {
    const { storage } = await mac()
    const p = { ...newPlasmid('pSeq'), sequence: 'ACGT'.repeat(40), length: 160 }
    await storage.save('plasmids', plasmidRow(p))
    const user = userEvent.setup()
    app(storage, `/plasmids/${p.id}`)

    await user.click(await screen.findByRole('tab', { name: /Sequence/ }))
    const lines = document.querySelectorAll('.seq-bases')
    // 160 bases wrap at 60, so three lines of bases and three of the other strand.
    expect(lines).toHaveLength(6)
    expect(lines[0].textContent).toBe('ACGT'.repeat(15))
    // The other strand is under it, read in the same direction.
    expect(lines[1].textContent).toBe('TGCA'.repeat(15))

    // Dragging from the first line to the second selects across them. In jsdom
    // every box is zero wide, so a drag lands on the first base of each line.
    fireEvent.pointerDown(lines[0], { button: 0, clientX: 0 })
    fireEvent.pointerMove(lines[2], { clientX: 0 })
    expect(await screen.findByText('1–61')).toBeInTheDocument()
    expect(screen.getByText(/61 bp/)).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Add a feature here' }))
    const panel = screen.getByRole('dialog')
    expect(within(panel).getByLabelText('From')).toHaveValue(1)
    expect(within(panel).getByLabelText('To')).toHaveValue(61)
    await user.clear(within(panel).getByLabelText('Name'))
    await user.type(within(panel).getByLabelText('Name'), 'my insert')
    await user.click(within(panel).getByRole('button', { name: 'Save' }))

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    // It is drawn over the bases: one bar a line, so a feature running over
    // two lines is drawn twice.
    expect(await screen.findAllByRole('button', { name: /my insert/ })).toHaveLength(2)
    await user.click(screen.getByRole('tab', { name: /Features/ }))
    expect(screen.getByRole('cell', { name: /my insert/ })).toBeInTheDocument()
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

    await user.click(await screen.findByRole('tab', { name: /Features/ }))
    await user.click(screen.getByRole('button', { name: 'Add a feature' }))
    const panel = screen.getByRole('dialog')
    await user.selectOptions(within(panel).getByLabelText('Kind'), 'phosphorylation')
    await user.selectOptions(within(panel).getByLabelText('In which coding sequence'), 'cds1')
    await user.type(within(panel).getByLabelText('Residue'), '3')
    expect(within(panel).getByText('Residue 3 is bases 47–49.')).toBeInTheDocument()
    await user.click(within(panel).getByRole('button', { name: 'Save' }))

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(screen.getByRole('cell', { name: 'residue 3' })).toBeInTheDocument()
    expect(screen.getByRole('cell', { name: /Phosphorylation site/ })).toBeInTheDocument()
  })

  it('the enzymes on the map are the ones chosen in the side panel', async () => {
    const { storage } = await mac()
    const p = { ...newPlasmid('pCut'), sequence: `${'AAAA'}GAATTC${'TTTT'}CTGCAG${'GG'}`, length: 22 }
    await storage.save('plasmids', plasmidRow(p))
    const user = userEvent.setup()
    app(storage, `/plasmids/${p.id}`)

    await user.click(await screen.findByRole('tab', { name: /Enzymes/ }))
    expect(screen.getByRole('cell', { name: 'EcoRI' })).toBeInTheDocument()
    expect(screen.queryByRole('cell', { name: 'PstI' })).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Choose enzymes' }))
    const panel = screen.getByRole('dialog')
    await user.type(within(panel).getByLabelText('Search'), 'PstI')
    await user.click(within(panel).getByRole('checkbox'))
    await user.click(within(panel).getByRole('button', { name: 'Close' }))
    expect(screen.getByRole('cell', { name: 'PstI' })).toBeInTheDocument()
  })

  it('lists the primers that bind, searched out of the repository', async () => {
    const { storage } = await mac()
    const p = { ...newPlasmid('pBind'), sequence: `GAATTC${'ACGTTGCA'.repeat(8)}`, length: 70 }
    await storage.save('plasmids', plasmidRow(p))
    await storage.save('primers', primerRow({ ...newPrimer('oBinds'), sequence: 'GAATTCACGTTGCAACGT', purpose: 'pcr' }))
    await storage.save('primers', primerRow({ ...newPrimer('oElsewhere'), sequence: 'TTTTTTTTGGGGGGGG' }))
    const user = userEvent.setup()
    app(storage, `/plasmids/${p.id}`)

    await user.click(await screen.findByRole('tab', { name: /Primers/ }))
    expect(screen.getByRole('cell', { name: 'oBinds' })).toBeInTheDocument()
    expect(screen.getByRole('cell', { name: 'PCR' })).toBeInTheDocument()
    expect(screen.queryByRole('cell', { name: 'oElsewhere' })).not.toBeInTheDocument()
  })

  it('is archived before it can be deleted, and comes back from the archive', async () => {
    const { storage } = await mac()
    const p = newPlasmid('pGone')
    await storage.save('plasmids', plasmidRow(p))
    const user = userEvent.setup()
    const view = app(storage, `/plasmids/${p.id}`)

    await user.click(await screen.findByRole('button', { name: 'Archive' }))
    // Off the list, but still in storage: archiving is not deleting.
    await waitFor(() => expect(screen.getByRole('heading', { level: 1, name: 'Plasmids' })).toBeInTheDocument())
    expect(screen.queryByRole('link', { name: /pGone/ })).not.toBeInTheDocument()
    expect(await storage.cache.list('plasmids')).toHaveLength(1)
    view.unmount()

    app(storage, '/archive')
    // One Archive screen, a section per kind (V2.29.0): open Plasmids, tick
    // the plasmid, put it back.
    await user.click(await screen.findByRole('button', { name: 'Plasmids' }))
    await user.click(await screen.findByRole('checkbox', { name: 'pGone' }))
    await user.click(screen.getByRole('button', { name: 'Put back (1)' }))
    await waitFor(() => expect(screen.queryByRole('checkbox', { name: 'pGone' })).not.toBeInTheDocument())
  })

  it('deletes for good from the archive, and only from there', async () => {
    const { storage } = await mac()
    await storage.save('plasmids', plasmidRow({ ...newPlasmid('pDone'), archived_at: new Date().toISOString() }))
    const user = userEvent.setup()
    app(storage, '/archive')

    await user.click(await screen.findByRole('button', { name: 'Plasmids' }))
    await user.click(await screen.findByRole('checkbox', { name: 'pDone' }))
    await user.click(screen.getByRole('button', { name: 'Delete for good (1)' }))
    await waitFor(async () => expect(await storage.cache.list('plasmids')).toHaveLength(0))
  })
  it('takes an enzyme off the map from its own row, with no trip to the long list', async () => {
    const { storage } = await mac()
    const p = { ...newPlasmid('pDrop'), sequence: `${'AAAA'}GAATTC${'TTTT'}AAGCTT${'GG'}`, length: 22 }
    await storage.save('plasmids', plasmidRow(p))
    const user = userEvent.setup()
    app(storage, `/plasmids/${p.id}`)

    await user.click(await screen.findByRole('tab', { name: /Enzymes/ }))
    expect(screen.getByRole('cell', { name: 'EcoRI' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Take EcoRI off the map' }))
    await waitFor(() => expect(screen.queryByRole('cell', { name: 'EcoRI' })).not.toBeInTheDocument())
    expect(screen.getByRole('cell', { name: 'HindIII' })).toBeInTheDocument()
  })

  it('takes a primer off the map from its own row', async () => {
    const { storage } = await mac()
    const p = { ...newPlasmid('pDropPrimer'), sequence: `GAATTC${'ACGTTGCA'.repeat(8)}`, length: 70 }
    await storage.save('plasmids', plasmidRow(p))
    await storage.save('primers', primerRow({ ...newPrimer('oOne'), sequence: 'GAATTCACGTTGCAACGT' }))
    const user = userEvent.setup()
    app(storage, `/plasmids/${p.id}`)

    await user.click(await screen.findByRole('tab', { name: /Primers/ }))
    expect(await screen.findByRole('cell', { name: 'oOne' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Take oOne off the map' }))
    await waitFor(() => expect(screen.queryByRole('cell', { name: 'oOne' })).not.toBeInTheDocument())
  })

  it('shows the drawing toggles only where something is drawn, and adds an enzyme from the editor', async () => {
    const { storage } = await mac()
    const p = { ...newPlasmid('pBar'), sequence: `${'AAAA'}GAATTC${'TTTT'}`, length: 14 }
    await storage.save('plasmids', plasmidRow(p))
    const user = userEvent.setup()
    app(storage, `/plasmids/${p.id}`)

    const toggles = await screen.findByRole('group', { name: 'What to show' })
    expect(within(toggles).getByRole('button', { name: 'Show features' })).toHaveAttribute('aria-pressed', 'true')

    await user.click(screen.getByRole('tab', { name: /Enzymes/ }))
    expect(screen.queryByRole('group', { name: 'What to show' })).not.toBeInTheDocument()

    await user.click(screen.getByRole('tab', { name: 'Map' }))
    await user.click(screen.getByRole('button', { name: 'Add an enzyme' }))
    const panel = screen.getByRole('dialog', { name: 'Add an enzyme' })
    await user.type(within(panel).getByLabelText('Name'), 'BenchI')
    await user.type(within(panel).getByLabelText(/Site, with the cuts marked/), 'G^AATT_C')
    await user.click(within(panel).getByRole('button', { name: 'Add the enzyme' }))

    await user.click(screen.getByRole('tab', { name: /Enzymes/ }))
    expect(screen.getByRole('cell', { name: 'BenchI' })).toBeInTheDocument()
  })
})
