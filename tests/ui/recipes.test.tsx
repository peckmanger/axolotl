import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { newComponent, newRecipe, recipeRow } from '../../src/domain/recipes'
import { RecipePage, RecipesPage } from '../../src/recipes/RecipesPages'
import { ArchiveScreen } from '../../src/settings/ArchiveScreen'
import { ContextMenu } from '../../src/shell/ContextMenu'
import { TabsProvider } from '../../src/shell/tabs'
import { LocalCache } from '../../src/storage/cache'
import { FolderStore } from '../../src/storage/folder/folderStore'
import type { Row } from '../../src/storage/kinds'
import { Storage } from '../../src/storage/storage'
import { StorageProvider } from '../../src/storage/StorageProvider'
import { MemoryRemote } from '../../src/storage/sync/memoryRemote'
import { FakeDirHandle, FakeDisk, memoryHandleStore } from '../fakes/fakeFs'
import { quietSync } from '../fakes/quietSync'

// The recipe book on the computer (V2.26.0): a recipe reads at the batch size
// you are making, and it is archived rather than deleted — the Archive screen
// (V2.29.0) is where it comes back from.

let n = 0
const ROOT = 'iCloud/Axolotl'

async function mac() {
  const disk = new FakeDisk()
  disk.mkdir(ROOT)
  const folder = new FolderStore(memoryHandleStore(), { supported: true, picker: async () => new FakeDirHandle(disk, ROOT), newId: () => 'lab' })
  const storage = new Storage(await LocalCache.open(`ui-recipes-${n++}`), folder, new MemoryRemote())
  await folder.connect()
  await quietSync(storage)
  return storage
}

function app(storage: Storage, path: string) {
  return render(
    <StorageProvider storage={storage}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/recipes" element={<RecipesPage />} />
          <Route path="/recipes/:id" element={<RecipePage />} />
          <Route path="/archive" element={<ArchiveScreen />} />
        </Routes>
      </MemoryRouter>
    </StorageProvider>,
  )
}

const medium = () =>
  newRecipe('Complete medium', {
    volume: 500,
    volume_unit: 'mL',
    diluent: 'RPMI',
    tags: ['culture'],
    shelf_life_days: 14,
    components: [newComponent({ name: 'Albumax', stock: 10, final: 0.5, unit: '%' }), newComponent({ name: 'NaHCO₃', amount: 2.1, amountUnit: 'g' })],
  })

beforeEach(() => {
  vi.spyOn(window, 'confirm').mockReturnValue(true)
})

it('lists a recipe with what it is, and finds it by tag', async () => {
  const storage = await mac()
  await storage.save('recipes', recipeRow(medium()) as Row)
  await storage.save('recipes', recipeRow(newRecipe('TAE 50×', { kind: 'buffer' })) as Row)
  const user = userEvent.setup()
  app(storage, '/recipes')

  expect(await screen.findByRole('link', { name: /Complete medium/ })).toBeInTheDocument()
  expect(screen.getByRole('link', { name: /TAE 50×/ })).toBeInTheDocument()
  await user.type(screen.getByLabelText('Search recipes'), 'culture')
  await waitFor(() => expect(screen.queryByRole('link', { name: /TAE 50×/ })).not.toBeInTheDocument())
  expect(screen.getByRole('link', { name: /Complete medium/ })).toBeInTheDocument()
})

it('reads at the batch size you are making', async () => {
  const storage = await mac()
  const r = medium()
  await storage.save('recipes', recipeRow(r) as Row)
  const user = userEvent.setup()
  app(storage, `/recipes/${r.id}`)

  // As written: 0.5 % from a 10 % stock in 500 mL.
  expect(await screen.findByRole('cell', { name: '25 mL' })).toBeInTheDocument()
  expect(screen.getByRole('cell', { name: '2.1 g' })).toBeInTheDocument()
  expect(screen.getByRole('cell', { name: '475 mL RPMI' })).toBeInTheDocument()

  const batch = screen.getByLabelText('Batch volume')
  await user.clear(batch)
  await user.type(batch, '250')
  expect(await screen.findByRole('cell', { name: '12.5 mL' })).toBeInTheDocument()
  expect(screen.getByRole('cell', { name: '1.05 g' })).toBeInTheDocument()
})

it('is archived from its own page and comes back from the Archive', async () => {
  const storage = await mac()
  const r = medium()
  await storage.save('recipes', recipeRow(r) as Row)
  const user = userEvent.setup()
  const view = app(storage, `/recipes/${r.id}`)

  await user.click(await screen.findByRole('button', { name: 'Archive' }))
  await waitFor(async () => expect((await storage.cache.get('recipes', r.id))?.data.deleted_at).toBeTruthy())
  view.unmount()

  app(storage, '/archive')
  await user.click(await screen.findByRole('button', { name: 'Recipes' }))
  await user.click(await screen.findByRole('checkbox', { name: 'Complete medium' }))
  await user.click(screen.getByRole('button', { name: 'Put back (1)' }))
  await waitFor(async () => expect((await storage.cache.get('recipes', r.id))?.data.deleted_at).toBeNull())
})

it('deletes a recipe for good from its own page, once you say so (V2.30.1)', async () => {
  const storage = await mac()
  const r = medium()
  await storage.save('recipes', recipeRow(r) as Row)
  const user = userEvent.setup()
  app(storage, `/recipes/${r.id}`)

  vi.mocked(window.confirm).mockReturnValueOnce(false)
  await user.click(await screen.findByRole('button', { name: 'Delete' }))
  expect(await storage.cache.get('recipes', r.id)).toBeTruthy()

  await user.click(screen.getByRole('button', { name: 'Delete' }))
  expect(await screen.findByText('No recipes yet')).toBeInTheDocument()
  expect(await storage.cache.get('recipes', r.id)).toBeUndefined()
})

it('keeps the recipe and says so when the server cannot be reached', async () => {
  const storage = await mac()
  const r = medium()
  await storage.save('recipes', recipeRow(r) as Row)
  vi.spyOn(storage.sync.remote, 'purge').mockRejectedValue(new Error('offline'))
  const user = userEvent.setup()
  app(storage, `/recipes/${r.id}`)
  await user.click(await screen.findByRole('button', { name: 'Delete' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('could not be deleted')
  expect(await storage.cache.get('recipes', r.id)).toBeTruthy()
})

it('archives or deletes a recipe from a right-click in the book', async () => {
  const storage = await mac()
  const [a, b] = [medium(), newRecipe('TAE 50×', { kind: 'buffer' })]
  for (const r of [a, b]) await storage.save('recipes', recipeRow(r) as Row)
  const user = userEvent.setup()
  render(
    <StorageProvider storage={storage}>
      <MemoryRouter initialEntries={['/recipes']}>
        <TabsProvider>
          <Routes>
            <Route path="/recipes" element={<RecipesPage />} />
          </Routes>
          <ContextMenu />
        </TabsProvider>
      </MemoryRouter>
    </StorageProvider>,
  )
  fireEvent.contextMenu(await screen.findByRole('link', { name: /Complete medium/ }))
  await user.click(await screen.findByRole('menuitem', { name: 'Archive recipe' }))
  await waitFor(async () => expect((await storage.cache.get('recipes', a.id))?.data.deleted_at).toBeTruthy())

  fireEvent.contextMenu(screen.getByRole('link', { name: /TAE 50×/ }))
  await user.click(await screen.findByRole('menuitem', { name: 'Delete recipe for good' }))
  await waitFor(async () => expect(await storage.cache.get('recipes', b.id)).toBeUndefined())
})
