import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { newModule, type DigestModule, type SequenceModule } from '../../src/domain/modules'
import { newProtocol, type ProtocolVersion } from '../../src/domain/protocols'
import { newPlasmid, plasmidRow } from '../../src/domain/plasmids'
import { cleanSequence } from '../../src/domain/enzymes'
import { Builder } from '../../src/protocols/Builder'
import { ProtocolReader } from '../../src/protocols/ProtocolPages'
import { EnzymePicker } from '../../src/dna/EnzymePicker'
import { ENZYMES } from '../../src/domain/enzymes'
import { LocalCache } from '../../src/storage/cache'
import { FolderStore } from '../../src/storage/folder/folderStore'
import { Storage } from '../../src/storage/storage'
import { StorageProvider } from '../../src/storage/StorageProvider'
import { MemoryRemote } from '../../src/storage/sync/memoryRemote'
import { FakeDirHandle, FakeDisk, memoryHandleStore } from '../fakes/fakeFs'
import { quietSync } from '../fakes/quietSync'

// V2.25.0 through the screens: the "Plasmids/DNA used in this protocol"
// section, the enzyme picker you can type into, and a digest that still shows
// its pipetting volumes once the protocol is locked and read in an experiment.

let n = 0
const ROOT = 'iCloud/Axolotl'

async function mac() {
  const disk = new FakeDisk()
  disk.mkdir(ROOT)
  const folder = new FolderStore(memoryHandleStore(), { supported: true, picker: async () => new FakeDirHandle(disk, ROOT), newId: () => 'lab' })
  const storage = new Storage(await LocalCache.open(`ui-dnaused-${n++}`), folder, new MemoryRemote())
  await folder.connect()
  await quietSync(storage)
  return storage
}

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

async function withPlasmid(storage: Storage, name = 'pK13') {
  const p = { ...newPlasmid(name), sequence: cleanSequence(SEQUENCE), length: cleanSequence(SEQUENCE).length, circular: true }
  await storage.save('plasmids', plasmidRow(p))
  return p
}

function builder(storage: Storage, v: ProtocolVersion) {
  return render(
    <StorageProvider storage={storage}>
      <MemoryRouter>
        <Builder version={v} folders={[]} onlyVersion />
      </MemoryRouter>
    </StorageProvider>,
  )
}

describe('the DNA used in a protocol, in the builder (V2.25.0)', () => {
  it('gives the protocol its section as soon as a DNA step is in it, and lists what a step searched out', async () => {
    const storage = await mac()
    const plasmid = await withPlasmid(storage)
    const user = userEvent.setup()
    const v = newProtocol('Clone', null)
    v.modules = [newModule('digest', 'd1')]
    builder(storage, v)

    // The section appears by itself, with nothing in it yet.
    const section = await screen.findByRole('region', { name: 'Plasmids and DNA used in this protocol' })
    expect(within(section).getByText(/Nothing yet/)).toBeInTheDocument()

    // Searching the whole repository from inside the digest step adds the
    // plasmid to the section at the top, and chooses it for the step.
    await user.click(await screen.findByRole('button', { name: /Search the whole repository/ }))
    await user.click(await screen.findByRole('button', { name: /pK13/ }))
    await waitFor(() => expect(within(section).getAllByText('pK13').length).toBeGreaterThan(0))
    expect(within(section).getByText(/used by/)).toBeInTheDocument()
    await waitFor(() => expect((screen.getByLabelText('Sequence') as HTMLSelectElement).selectedOptions[0].textContent).toContain('pK13'))
    expect(plasmid.name).toBe('pK13')
  })

  it('shows the DNA at the top and not as a step of its own', async () => {
    const storage = await mac()
    await withPlasmid(storage)
    const v = newProtocol('Clone', null)
    const seq: SequenceModule = { ...(newModule('sequence', 's1') as SequenceModule), name: 'pK13', sequence: SEQUENCE, circular: true }
    v.modules = [newModule('text', 't1'), seq, newModule('digest', 'd1')]
    builder(storage, v)
    await screen.findByRole('region', { name: 'Plasmids and DNA used in this protocol' })
    // Two steps, not three: the DNA entry is in the section above them.
    const list = screen.getByRole('list', { name: 'Protocol steps' })
    await waitFor(() => expect(within(list).getAllByRole('listitem', { name: /^Step \d/ })).toHaveLength(2))
  })
})

describe('a locked protocol read inside an experiment (V2.25.0)', () => {
  it('still shows the digest’s pipetting volumes', async () => {
    const storage = await mac()
    await withPlasmid(storage)
    const seq: SequenceModule = { ...(newModule('sequence', 's1') as SequenceModule), name: 'pK13', sequence: SEQUENCE, circular: true }
    const digest: DigestModule = { ...(newModule('digest', 'd1') as DigestModule), templateModule: 's1', enzymes: ['EcoRI', 'HindIII'] }
    const v: ProtocolVersion = { ...newProtocol('Clone', null), modules: [newModule('dna_used', 'u'), seq, digest], locked: true }
    render(
      <StorageProvider storage={storage}>
        <MemoryRouter>
          <ProtocolReader v={v} ctx="plan" timeline={false} />
        </MemoryRouter>
      </StorageProvider>,
    )
    // The reaction, worked out from the sequence in the repository: 5 µL of
    // DNA, 5 µL of buffer, 1 µL of each enzyme and 38 µL of water.
    expect(await screen.findByText('38 µL', { selector: 'td' })).toBeInTheDocument()
    expect(screen.getAllByText('5.0 µL', { selector: 'td' })).toHaveLength(2)
    // And the section at the top says what the protocol works on.
    expect(screen.getByRole('region', { name: 'Plasmids and DNA used in this protocol' })).toBeInTheDocument()
  })
})

describe('choosing an enzyme by typing (V2.25.0)', () => {
  it('matches on the name and on the site, and picks with Enter', async () => {
    const user = userEvent.setup()
    const picked: string[] = []
    render(<EnzymePicker id="e" enzymes={ENZYMES} chosen={['EcoRI']} onPick={(name) => picked.push(name)} />)
    const box = screen.getByRole('combobox', { name: 'Add an enzyme' })
    await user.type(box, 'bsa')
    expect(await screen.findByRole('option', { name: /BsaI/ })).toBeInTheDocument()
    await user.keyboard('{Enter}')
    expect(picked).toEqual(['BsaI'])

    // A site finds its enzyme, and one already chosen is not offered again.
    await user.clear(box)
    await user.type(box, 'GAATTC')
    await waitFor(() => expect(screen.queryByRole('option', { name: /EcoRI ·/ })).toBeNull())
    expect(screen.getByRole('listbox', { name: 'Enzymes' })).toBeInTheDocument()
  })
})
