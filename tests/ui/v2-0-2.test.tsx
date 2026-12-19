import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { calcDef } from '../../src/calc'
import { CalcPage, } from '../../src/calc/CalcPage'
import { requiredFields } from '../../src/calc/CalcForm'
import { newReagent, reagentRow } from '../../src/domain/reagents'
import { ReagentPage } from '../../src/reagents/ReagentsPage'
import { SettingsPage } from '../../src/settings/SettingsPage'
import { LocalCache } from '../../src/storage/cache'
import { FolderStore } from '../../src/storage/folder/folderStore'
import { Storage } from '../../src/storage/storage'
import { StorageProvider } from '../../src/storage/StorageProvider'
import { MemoryRemote } from '../../src/storage/sync/memoryRemote'
import { FakeDirHandle, FakeDisk, memoryHandleStore } from '../fakes/fakeFs'
import { quietSync } from '../fakes/quietSync'

// V2.0.2, the small fixes: calculator dots and summary, Settings → Archive,
// and a reagent's name searching the chemical library.

let n = 0
async function mac() {
  const disk = new FakeDisk()
  disk.mkdir('iCloud/Axolotl')
  const folder = new FolderStore(memoryHandleStore(), { supported: true, picker: async () => new FakeDirHandle(disk, 'iCloud/Axolotl'), newId: () => 'lab' })
  const storage = new Storage(await LocalCache.open(`ui-v202-${n++}`), folder, new MemoryRemote())
  await folder.connect()
  await quietSync(storage)
  return storage
}

function app(storage: Storage | null, path: string) {
  const routes = (
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/settings/:section" element={<SettingsPage />} />
        <Route path="/reagents/:id" element={<ReagentPage />} />
        <Route path="/calc/:id" element={<CalcPage />} />
      </Routes>
    </MemoryRouter>
  )
  return render(storage ? <StorageProvider storage={storage}>{routes}</StorageProvider> : routes)
}

describe('calculator fields', () => {
  it('the calculator itself says which fields must be filled in', () => {
    const molarity = calcDef('molarity')!
    const need = requiredFields(molarity, {})
    expect(need.has('mw')).toBe(true)
    expect(need.has('compound')).toBe(false)
  })

  it('a dot marks them, and the answer sits in the summary beside the inputs', async () => {
    app(null, '/calc/dilution')
    expect((await screen.findAllByTitle('Must be filled in')).length).toBeGreaterThan(0)
    expect(document.querySelector('.calc-sum .calc-summary')).not.toBeNull()
  })
})

describe('Settings → Archive', () => {
  it('is called Archive, and the old Repositories address still leads there', async () => {
    const storage = await mac()
    app(storage, '/settings/repositories')
    expect(await screen.findByRole('heading', { name: 'Protocol archive' })).toBeInTheDocument()
    expect(screen.getAllByText('Archive').length).toBeGreaterThan(0)
    expect(screen.queryByText('Repositories')).toBeNull()
  })
})

describe('a reagent name', () => {
  it('searches the chemical library and fills in the molar mass', async () => {
    const storage = await mac()
    const r = newReagent('New reagent')
    await storage.save('reagents', reagentRow(r))
    const user = userEvent.setup()
    app(storage, `/reagents/${r.id}?edit=1`)
    const name = await screen.findByLabelText('Name')
    await user.clear(name)
    await user.type(name, 'HEPES')
    await user.click(await screen.findByRole('option', { name: /HEPES/ }))
    expect(screen.getByLabelText('Molar mass (g/mol)')).toHaveValue(238.3)
  })
})
