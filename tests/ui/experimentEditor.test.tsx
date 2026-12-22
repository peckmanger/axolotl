import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { newModule } from '../../src/domain/modules'
import { experimentRow, projectRow, toExperiment, type Experiment, type Project } from '../../src/domain/projects'
import { newProtocol, versionRow } from '../../src/domain/protocols'
import { ExperimentPage } from '../../src/projects/ProjectsPages'
import { LocalCache } from '../../src/storage/cache'
import { FolderStore } from '../../src/storage/folder/folderStore'
import { Storage } from '../../src/storage/storage'
import { StorageProvider } from '../../src/storage/StorageProvider'
import { MemoryRemote } from '../../src/storage/sync/memoryRemote'
import { FakeDirHandle, FakeDisk, memoryHandleStore } from '../fakes/fakeFs'
import { quietSync } from '../fakes/quietSync'

// V2.18.0: the experiment gets the builder, and the protocol is picked from
// the shelf in a lightbox. V2.19.0: the results elements that go in it.

let n = 0
const ROOT = 'iCloud/Axolotl'

async function mac() {
  const disk = new FakeDisk()
  disk.mkdir(ROOT)
  const folder = new FolderStore(memoryHandleStore(), { supported: true, picker: async () => new FakeDirHandle(disk, ROOT), newId: () => 'lab' })
  const storage = new Storage(await LocalCache.open(`ui-xeditor-${n++}`), folder, new MemoryRemote())
  await folder.connect()
  await quietSync(storage)
  return storage
}

const project: Project = { id: crypto.randomUUID(), parent_id: null, code: '0001', name: 'Knock-outs', colour: '#ff5000', status: 'active', due_date: null, notes: null }

async function stocked() {
  const storage = await mac()
  await storage.save('projects', projectRow(project))
  const x: Experiment = toExperiment({ id: crypto.randomUUID(), project_id: project.id, code: '0001-0000-0031', name: 'Kelch13 digest check', status: 'planned', settings: {} })
  await storage.save('experiments', experimentRow(x))
  const midi = {
    ...newProtocol('Midiprep', 'Cloning'),
    locked: true,
    modules: [{ ...newModule('reagent'), name: 'NucleoBond midi kit', amount: '1', unit: 'kit' }, { ...newModule('text'), body: 'Elute in 50 µL EB.' }],
  }
  const digest = { ...newProtocol('Diagnostic digest', 'Cloning'), locked: true, modules: [{ ...newModule('text'), body: 'Cut with EcoRI.' }] }
  await storage.save('protocol_versions', versionRow(midi))
  await storage.save('protocol_versions', versionRow(digest))
  return { storage, x }
}

function app(storage: Storage, path: string) {
  return render(
    <StorageProvider storage={storage}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/experiments/:id" element={<ExperimentPage />} />
          <Route path="*" element={<p>elsewhere</p>} />
        </Routes>
      </MemoryRouter>
    </StorageProvider>,
  )
}

describe('the experiment editor', () => {
  it('picks a protocol from the shelf in a lightbox and keeps it', async () => {
    const { storage, x } = await stocked()
    const user = userEvent.setup()
    app(storage, `/experiments/${x.id}`)
    const build = (await screen.findByRole('heading', { name: 'The experiment' })).closest('section') as HTMLElement
    await user.click(within(build).getByRole('button', { name: /^Protocol/ }))

    const picker = await screen.findByRole('dialog', { name: 'Pick a protocol' })
    expect(within(picker).getAllByRole('button', { name: /Midiprep|Diagnostic digest/ })).toHaveLength(2)
    await user.type(within(picker).getByLabelText('Search protocols'), 'midi')
    expect(within(picker).queryByRole('button', { name: /Diagnostic digest/ })).toBeNull()
    await user.click(within(picker).getByRole('button', { name: /Midiprep/ }))

    expect(await within(build).findByText('Midiprep')).toBeInTheDocument()
    expect(within(build).getByRole('button', { name: 'Start run' })).toBeInTheDocument()
    // It is saved as the experiment's protocol, so everything that already
    // knew about one protocol still works.
    await waitFor(async () => expect(((await storage.cache.get('experiments', x.id))!.data as unknown as { protocol_template_id: string | null }).protocol_template_id).toBeTruthy())
  })

  it('adds an aim and a verdict, and lists them in the order they were added', async () => {
    const { storage, x } = await stocked()
    const user = userEvent.setup()
    app(storage, `/experiments/${x.id}`)
    const build = (await screen.findByRole('heading', { name: 'The experiment' })).closest('section') as HTMLElement
    await user.click(within(build).getByRole('button', { name: /^Aim/ }))
    await user.type(await within(build).findByLabelText('Aim'), 'Confirm the midiprep')
    await user.tab()
    await user.click(within(build).getByRole('button', { name: /^Verdict/ }))
    await user.click(await within(build).findByRole('radio', { name: 'It did not work' }))

    // The verdict reaches the card's own title once it is saved. Matching the
    // title specifically, rather than the text anywhere, keeps this from
    // racing the radio button of the same name in the open card below it.
    expect(await within(build).findByText('It did not work', { selector: '.xb-title .grow' })).toBeInTheDocument()
    const kinds = within(build).getAllByText(/^(Aim|Verdict)$/, { selector: '.xb-kind' }).map((e) => e.textContent)
    expect(kinds).toEqual(['Aim', 'Verdict'])
  })

  it('gathers everything the protocols use', async () => {
    const { storage, x } = await stocked()
    const user = userEvent.setup()
    app(storage, `/experiments/${x.id}`)
    const build = (await screen.findByRole('heading', { name: 'The experiment' })).closest('section') as HTMLElement
    await user.click(within(build).getByRole('button', { name: /^Protocol/ }))
    await user.click(within(await screen.findByRole('dialog', { name: 'Pick a protocol' })).getByRole('button', { name: /Midiprep/ }))

    const used = (await screen.findByRole('heading', { name: 'Everything used' })).closest('section') as HTMLElement
    expect(within(used).getByText('NucleoBond midi kit')).toBeInTheDocument()
    expect(within(used).getByText('1 kit')).toBeInTheDocument()
  })
})
