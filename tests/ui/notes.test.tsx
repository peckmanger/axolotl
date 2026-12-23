import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { NotePage, NotesPage } from '../../src/notes/NotesPages'
import { LocalCache } from '../../src/storage/cache'
import { FolderStore } from '../../src/storage/folder/folderStore'
import { Storage } from '../../src/storage/storage'
import { StorageProvider } from '../../src/storage/StorageProvider'
import { MemoryRemote } from '../../src/storage/sync/memoryRemote'
import { FakeDirHandle, FakeDisk, memoryHandleStore } from '../fakes/fakeFs'
import { quietSync } from '../fakes/quietSync'

// Notes end to end: written on the Mac, filed in the folder, and read on the
// phone, which may also write them.

let n = 0
const ROOT = 'iCloud/Axolotl'

async function mac() {
  const disk = new FakeDisk()
  disk.mkdir(ROOT)
  const folder = new FolderStore(memoryHandleStore(), { supported: true, picker: async () => new FakeDirHandle(disk, ROOT), newId: () => 'lab' })
  const storage = new Storage(await LocalCache.open(`ui-notes-${n++}`), folder, new MemoryRemote())
  await folder.connect()
  await quietSync(storage)
  const files = (dir: string) => [...((disk.lookup(`${ROOT}/${dir}`) as { children?: Map<string, unknown> })?.children?.keys() ?? [])]
  const json = (path: string) => JSON.parse(disk.read(`${ROOT}/${path}`)!)
  return { storage, files, json }
}

function app(storage: Storage, path = '/notes') {
  return render(
    <StorageProvider storage={storage}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/notes" element={<NotesPage />} />
          <Route path="/notes/:id" element={<NotePage />} />
        </Routes>
      </MemoryRouter>
    </StorageProvider>,
  )
}

beforeEach(() => {
  vi.spyOn(window, 'confirm').mockReturnValue(true)
})

describe('notes', () => {
  it('is written, filed in the folder, and found again by tag', async () => {
    const m = await mac()
    const user = userEvent.setup()
    await m.storage.save('projects', { id: 'p1', code: '0001', name: 'Knock-outs', status: 'active', colour: '#00a9cc', parent_id: null })
    app(m.storage)

    await user.click(await screen.findByRole('button', { name: 'New note' }))
    await user.type(await screen.findByLabelText('Title'), 'Gel ran short')
    await user.type(screen.getByLabelText('Category'), 'Result')
    await user.selectOptions(screen.getByLabelText('Project'), 'p1')
    await user.type(screen.getByLabelText('Tags'), '#gel #3D7')
    await user.click(screen.getByLabelText('Pin to the top of the list'))

    // The Markdown view: the formatted view is ProseMirror, which jsdom can't type into.
    await user.click(screen.getByRole('button', { name: 'Markdown' }))
    const body = screen.getByLabelText('Note')
    await user.type(body, 'Ran at 120 V for too long.')
    // The toolbar works on the selection, and the heading goes on the line.
    await user.click(screen.getByRole('button', { name: 'Heading' }))
    expect(screen.getByLabelText('Note')).toHaveValue('## Ran at 120 V for too long.')

    // Back to formatted: the line shows as a heading, without its ##.
    await user.click(screen.getByRole('button', { name: 'Formatted' }))
    expect((await screen.findByText('Ran at 120 V for too long.')).closest('h2')).not.toBeNull()

    await screen.findByText('Saved', {}, { timeout: 3000 })
    await waitFor(() => expect(m.files('notes')).toHaveLength(1))
    const [file] = m.files('notes')
    expect(m.json(`notes/${file}`)).toMatchObject({ title: 'Gel ran short', category: 'Result', project_id: 'p1', tags: ['gel', '3d7'], pinned: true, body: '## Ran at 120 V for too long.' })

    // Back on the list: pinned, and findable by its tag.
    app(m.storage)
    const list = await screen.findAllByText('Gel ran short')
    expect(list.length).toBeGreaterThan(0)
    await user.click((await screen.findAllByRole('button', { name: '#gel' }))[0])
    expect((await screen.findAllByText('Gel ran short')).length).toBeGreaterThan(0)
  })

  it('the phone can write one without a folder', async () => {
    const remote = new MemoryRemote()
    const folder = new FolderStore(memoryHandleStore(), { supported: false, picker: async () => Promise.reject(new Error()) })
    const storage = new Storage(await LocalCache.open(`ui-notes-phone-${n++}`), folder, remote)
    await storage.start()
    const user = userEvent.setup()
    app(storage)

    await user.click(await screen.findByRole('button', { name: 'New note' }))
    await user.type(await screen.findByLabelText('Title'), 'Incubator is at 36')
    await screen.findByText('Saved', {}, { timeout: 3000 })
    await storage.syncNow()
    await waitFor(async () => expect((await remote.changesSince('notes', null, 50)).map((r) => r.title)).toContain('Incubator is at 36'))
  })

  it('leaving a note saves what is waiting, once, and nothing when nothing is', async () => {
    const m = await mac()
    const user = userEvent.setup()
    const view = app(m.storage)
    await user.click(await screen.findByRole('button', { name: 'New note' }))
    const title = await screen.findByLabelText('Title')
    const save = vi.spyOn(m.storage, 'save')

    await user.type(title, 'Left early')
    await waitFor(() => expect(save).toHaveBeenCalled())
    await screen.findByText('Saved')
    const before = save.mock.calls.length
    view.unmount()
    expect(save).toHaveBeenCalledTimes(before)

    const again = app(m.storage, `/notes/${save.mock.calls[0][1].id}`)
    await user.type(await screen.findByLabelText('Title'), '!')
    const waiting = save.mock.calls.length
    again.unmount()
    expect(save).toHaveBeenCalledTimes(waiting + 1)
    expect(save.mock.lastCall![1]).toMatchObject({ title: 'Left early!' })
    await save.mock.results.at(-1)!.value
  })
})
