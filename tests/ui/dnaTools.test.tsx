import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { newModule, type DigestModule, type GelModule, type PcrModule, type SequenceModule } from '../../src/domain/modules'
import { newPlasmid, plasmidRow } from '../../src/domain/plasmids'
import { cleanSequence, reverseComplement } from '../../src/domain/enzymes'
import { InstrumentsSettings } from '../../src/instruments/InstrumentsPage'
import { PrimerDesignerPage } from '../../src/dna/PrimerDesigner'
import { ModuleEditor } from '../../src/protocols/ModuleEditor'
import { LocalCache } from '../../src/storage/cache'
import { FolderStore } from '../../src/storage/folder/folderStore'
import { Storage } from '../../src/storage/storage'
import { StorageProvider } from '../../src/storage/StorageProvider'
import { MemoryRemote } from '../../src/storage/sync/memoryRemote'
import { FakeDirHandle, FakeDisk, memoryHandleStore } from '../fakes/fakeFs'
import { quietSync } from '../fakes/quietSync'

// V2.20.0–V2.24.0 through the screens: an instrument saved as a record, a
// digest element that works the fragments out, a gel that takes its lanes
// from that digest, and the primer designer.

let n = 0
const ROOT = 'iCloud/Axolotl'

async function mac() {
  const disk = new FakeDisk()
  disk.mkdir(ROOT)
  const folder = new FolderStore(memoryHandleStore(), { supported: true, picker: async () => new FakeDirHandle(disk, ROOT), newId: () => 'lab' })
  const storage = new Storage(await LocalCache.open(`ui-dna-${n++}`), folder, new MemoryRemote())
  await folder.connect()
  await quietSync(storage)
  return storage
}

function app(storage: Storage, path: string) {
  return render(
    <StorageProvider storage={storage}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/instruments" element={<InstrumentsSettings />} />
          <Route path="/primers/design" element={<PrimerDesignerPage />} />
          <Route path="*" element={<p>elsewhere</p>} />
        </Routes>
      </MemoryRouter>
    </StorageProvider>,
  )
}

/** A plasmid with one EcoRI site and one HindIII site in known places. */
function filler(len: number, seed: number): string {
  let x = seed
  let out = ''
  for (let i = 0; i < len; i++) {
    x = (x * 1103515245 + 12345) % 2147483648
    out += 'ACG'[Math.floor(x / 65536) % 3]
  }
  return out
}
const SEQUENCE = filler(500, 7) + 'GAATTC' + filler(1000, 99) + 'AAGCTT' + filler(1500, 1234)

/** An editor for one module, with whatever other modules the protocol holds. */
function editor(storage: Storage, m: Parameters<typeof ModuleEditor>[0]['m'], modules: Parameters<typeof ModuleEditor>[0]['modules'], onChange = () => undefined) {
  return render(
    <StorageProvider storage={storage}>
      <MemoryRouter>
        <ModuleEditor m={m} modules={modules} onChange={onChange} />
      </MemoryRouter>
    </StorageProvider>,
  )
}

describe('instruments as records (V2.20.0)', () => {
  it('saves a machine and shows its make, model and service state', async () => {
    const storage = await mac()
    const user = userEvent.setup()
    app(storage, '/instruments')
    await user.click(await screen.findByRole('button', { name: 'New instrument' }))
    await user.type(screen.getByLabelText('Name'), 'Axio Observer 7')
    await user.selectOptions(screen.getByLabelText('Kind'), 'microscope')
    await user.type(screen.getByLabelText('Manufacturer'), 'Zeiss')
    await user.type(screen.getByLabelText('Model'), 'Observer 7')
    await user.type(screen.getByLabelText('Where it stands'), 'Room 4.12')
    await user.type(screen.getByLabelText('Next service due'), '2020-01-01')
    await user.click(screen.getByRole('button', { name: 'Save' }))

    const row = within(await screen.findByRole('table')).getByRole('row', { name: /Axio Observer 7/ })
    expect(within(row).getByText('Microscope')).toBeInTheDocument()
    expect(within(row).getByText('Zeiss · Observer 7')).toBeInTheDocument()
    expect(within(row).getByText('Room 4.12')).toBeInTheDocument()
    // The date is in the past, so it is overdue.
    expect(row.querySelector('.service-overdue')).not.toBeNull()
  })

  it('says what instruments are for when there are none', async () => {
    const storage = await mac()
    app(storage, '/instruments')
    expect(await screen.findByText(/a protocol step can point at one/)).toBeInTheDocument()
  })
})

describe('the digest element (V2.22.0)', () => {
  const sequenceModule = (): SequenceModule => ({ ...(newModule('sequence') as SequenceModule), name: 'pTest', sequence: SEQUENCE, circular: true })

  it('picks up the sequence element the protocol holds', async () => {
    const storage = await mac()
    const user = userEvent.setup()
    const seq = sequenceModule()
    const digest = newModule('digest') as DigestModule
    const changes: DigestModule[] = []
    editor(storage, digest, [seq, digest], ((m: DigestModule) => changes.push(m)) as never)
    await user.selectOptions(await screen.findByLabelText('Sequence'), seq.id)
    expect(changes.some((c) => c.templateModule === seq.id)).toBe(true)
  })

  it('finds the sites, lists the fragments and lays the reaction out', async () => {
    const storage = await mac()
    const seq = sequenceModule()
    const digest: DigestModule = { ...(newModule('digest') as DigestModule), templateModule: seq.id, enzymes: ['EcoRI', 'HindIII'] }
    editor(storage, digest, [seq, digest])
    // 501 → 1507 is 1006 bases; the other side of the circle is 2006.
    expect(await screen.findAllByText('1.01 kb')).not.toHaveLength(0)
    expect(screen.getAllByText('2.01 kb')).not.toHaveLength(0)
    // The reaction: 1 µg at 200 ng/µL in 50 µL means 5 µL of DNA and 5 µL of
    // buffer, and 10 units of each enzyme at 10 U/µL is 1 µL each, so the water
    // makes 50 − 5 − 5 − 2 = 38 µL.
    expect(screen.getAllByText('5.0 µL', { selector: 'td' })).toHaveLength(2)
    expect(screen.getByText('38 µL', { selector: 'td' })).toBeInTheDocument()
    expect(screen.getByText(/double-digest finder/)).toBeInTheDocument()
    expect(screen.getByText('No-enzyme control (uncut)')).toBeInTheDocument()
  })

  it('offers each enzyme alone as a control only when there are two', async () => {
    const storage = await mac()
    const seq = sequenceModule()
    const one = { ...(newModule('digest') as DigestModule), templateModule: seq.id, enzymes: ['EcoRI'] }
    editor(storage, one, [seq, one])
    expect(await screen.findByText('No-enzyme control (uncut)')).toBeInTheDocument()
    expect(screen.queryByText('EcoRI alone')).toBeNull()
  })
})

describe('the PCR element (V2.22.0)', () => {
  it('works the product, the melting temperatures and the cycling out', async () => {
    const storage = await mac()
    const seq: SequenceModule = { ...(newModule('sequence') as SequenceModule), name: 'pTest', sequence: SEQUENCE, circular: true }
    const pcr: PcrModule = {
      ...(newModule('pcr') as PcrModule),
      templateModule: seq.id,
      forward: cleanSequence(SEQUENCE).slice(400, 422),
      reverse: reverseComplement(cleanSequence(SEQUENCE).slice(900, 922)),
    }
    editor(storage, pcr, [seq, pcr])
    expect(await screen.findByText(/522 bp product on pTest/)).toBeInTheDocument()
    expect(screen.getByText('No-template control')).toBeInTheDocument()
    expect(screen.getByText('Positive control')).toBeInTheDocument()
    // Q5 is the default, so annealing is the lower Tm plus three.
    expect(screen.getByText('Annealing')).toBeInTheDocument()
  })
})

describe('the gel plan (V2.24.0)', () => {
  it('takes its lanes, percentage and ladder from the digest above it', async () => {
    const storage = await mac()
    const seq: SequenceModule = { ...(newModule('sequence') as SequenceModule), name: 'pTest', sequence: SEQUENCE, circular: true }
    const digest: DigestModule = { ...(newModule('digest') as DigestModule), templateModule: seq.id, enzymes: ['EcoRI', 'HindIII'] }
    const gel: GelModule = { ...(newModule('gel') as GelModule), analyses: digest.id }
    editor(storage, gel, [seq, digest, gel])
    // Fragments of 1.01 and 2.01 kb, and the uncut control's supercoiled
    // (≈2.11 kb) and open-circular (≈4.52 kb) forms: a 1 % gel is the one
    // whose resolving range sits around them.
    expect(await screen.findByText('1 % agarose')).toBeInTheDocument()
    expect(screen.getByText(/about \d+ min at \d+ V/)).toBeInTheDocument()
    // Ladder first, then the digest, then the controls.
    const lanes = document.querySelectorAll('.lane-plan li')
    expect(lanes.length).toBeGreaterThan(3)
    expect(lanes[0].textContent).toContain('Ladder')
    expect(document.querySelectorAll('.lane-plan li.control').length).toBe(3)
    // An uncut plasmid is supercoiled: it runs ahead of its length, with the
    // linear form at its length and the nicked open circle behind (V2.31.0).
    expect(screen.getByText(/≈2.11 kb supercoiled \+ 3.01 kb linear \+ ≈4.52 kb open circle/)).toBeInTheDocument()
  })

  it('writes the plan into the lanes by itself when asked to', async () => {
    const storage = await mac()
    const seq: SequenceModule = { ...(newModule('sequence') as SequenceModule), name: 'pTest', sequence: SEQUENCE, circular: true }
    const digest: DigestModule = { ...(newModule('digest') as DigestModule), templateModule: seq.id, enzymes: ['EcoRI', 'HindIII'] }
    const gel: GelModule = { ...(newModule('gel') as GelModule), analyses: digest.id, followSource: true }
    const changes: GelModule[] = []
    editor(storage, gel, [seq, digest, gel], ((m: GelModule) => changes.push(m)) as never)
    await waitFor(() => expect(changes.length).toBeGreaterThan(0))
    const lanes = changes[changes.length - 1].gel.lanes
    expect(lanes[0].ladder).toBe(true)
    expect(lanes.map((l) => l.sample).join(' ')).toContain('EcoRI + HindIII')
    expect(lanes.some((l) => l.sample.includes('uncut'))).toBe(true)
  })
})

describe('the primer designer (V2.23.0)', () => {
  it('ranks pairs for a plasmid in the repository', async () => {
    const storage = await mac()
    const user = userEvent.setup()
    const seq = filler(0, 1) + mixed(3000, 77)
    const p = { ...newPlasmid('pDesign'), sequence: seq, length: seq.length, circular: true }
    await storage.save('plasmids', plasmidRow(p))
    app(storage, '/primers/design')
    // Wait for the repository to reach the picker before choosing from it.
    await screen.findByRole('option', { name: /pDesign/ })
    await user.selectOptions(screen.getByLabelText('Template'), p.id)
    await user.clear(screen.getByLabelText('Target from'))
    await user.type(screen.getByLabelText('Target from'), '1200')
    await user.clear(screen.getByLabelText('Target to'))
    await user.type(screen.getByLabelText('Target to'), '1700')
    expect(await screen.findByText(/Pair 1 ·/)).toBeInTheDocument()
    expect(screen.getAllByRole('button', { name: 'Save to repository' }).length).toBeGreaterThan(0)
  })

  it('works a melting temperature out three ways', async () => {
    const storage = await mac()
    const user = userEvent.setup()
    app(storage, '/primers/design')
    await user.click(await screen.findByRole('tab', { name: 'Melting temperature' }))
    await user.type(screen.getByLabelText('Oligo'), 'ACGTTGCAGTCCTACGATGG')
    expect(await screen.findByText(/20 bases · 55 % GC/)).toBeInTheDocument()
    const table = screen.getByRole('table')
    // 9 A/T and 11 G/C: 2×9 + 4×11 = 62.
    expect(within(table).getByRole('row', { name: /Wallace rule/ }).textContent).toContain('62.0 °C')
    expect(within(table).getByRole('row', { name: /Nearest neighbour/ })).toBeInTheDocument()
    expect(screen.getByText('ΔG°37')).toBeInTheDocument()
  })
})

/** A four-base template, for the designer. */
function mixed(len: number, seed: number): string {
  let x = seed
  let out = ''
  for (let i = 0; i < len; i++) {
    x = (x * 1103515245 + 12345) % 2147483648
    out += 'ACGT'[Math.floor(x / 65536) % 4]
  }
  return out
}
