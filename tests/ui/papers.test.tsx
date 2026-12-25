import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { newMark, marksRow } from '../../src/domain/paperMarks'
import { newPaper, paperRow, type Paper } from '../../src/domain/papers'
import { newProtocol, toVersion, versionRow } from '../../src/domain/protocols'
import { newModule } from '../../src/domain/modules'
import { projectRow } from '../../src/domain/projects'
import { forgetLibraryPlaceForTests, PapersPage } from '../../src/papers/PapersPage'
import { SendTo } from '../../src/papers/SendTo'
import { attachPdf, clearPaperSettingsForTests, PaperSettingsSync } from '../../src/papers/usePapers'
import { ArchiveScreen } from '../../src/settings/ArchiveScreen'
import { SettingsPage } from '../../src/settings/SettingsPage'
import { LocalCache } from '../../src/storage/cache'
import { FolderStore } from '../../src/storage/folder/folderStore'
import type { Row } from '../../src/storage/kinds'
import { Storage } from '../../src/storage/storage'
import { StorageProvider } from '../../src/storage/StorageProvider'
import { MemoryRemote } from '../../src/storage/sync/memoryRemote'
import { FakeDirHandle, FakeDisk, memoryHandleStore } from '../fakes/fakeFs'

// The Papers tab (V2.31.0): the library on the computer, and the promise that
// nothing of it leaves the lab book folder.

let n = 0
const ROOT = 'iCloud/Axolotl'
const PDF = '%PDF-1.4\n%%EOF'

async function mac() {
  const disk = new FakeDisk()
  disk.mkdir(ROOT)
  const folder = new FolderStore(memoryHandleStore(), { supported: true, picker: async () => new FakeDirHandle(disk, ROOT), newId: () => 'lab' })
  const remote = new MemoryRemote()
  const storage = new Storage(await LocalCache.open(`ui-papers-${n++}`), folder, remote)
  await folder.connect()
  return { storage, disk, remote }
}
async function phone() {
  const folder = new FolderStore(memoryHandleStore(), { supported: false, picker: () => Promise.reject(new Error('no picker')) })
  return new Storage(await LocalCache.open(`ui-papers-${n++}`), folder, new MemoryRemote())
}

function app(storage: Storage, path = '/papers') {
  return render(
    <StorageProvider storage={storage}>
      <MemoryRouter initialEntries={[path]}>
        <PaperSettingsSync />
        <Routes>
          <Route path="/papers" element={<PapersPage />} />
          <Route path="/archive" element={<ArchiveScreen />} />
          <Route path="/settings/:section" element={<SettingsPage />} />
          <Route path="*" element={<p>elsewhere</p>} />
        </Routes>
      </MemoryRouter>
    </StorageProvider>,
  )
}
const ariey = (fields: Partial<Paper> = {}) => newPaper({ title: 'A molecular marker', authors: [{ family: 'Ariey', given: 'F' }], year: '2014', journal: 'Nature', doi: '10.1038/nature12876', keywords: ['Kelch13'] }, { id: 'p1', ...fields })
const saved = async (storage: Storage) => (await storage.cache.list('papers', { includeDeleted: true })).map((r) => r.data)
const pdfs = (disk: FakeDisk) => {
  const d = disk.lookup(`${ROOT}/papers/files`)
  return d?.kind === 'dir' ? [...d.children.keys()] : []
}

beforeEach(() => {
  localStorage.clear()
  clearPaperSettingsForTests()
  forgetLibraryPlaceForTests()
  vi.spyOn(window, 'confirm').mockReturnValue(true)
})
afterEach(() => vi.restoreAllMocks())

describe('the library', () => {
  it('adds a pasted citation without going online when looking up is off', async () => {
    const { storage } = await mac()
    localStorage.setItem('axolotl:papers', JSON.stringify({ lookup: false }))
    const web = vi.spyOn(globalThis, 'fetch')
    const user = userEvent.setup()
    app(storage)
    await user.click((await screen.findAllByRole('button', { name: /Add paper/ }))[0])
    const dialog = await screen.findByRole('dialog', { name: 'Add papers' })
    fireEvent.change(within(dialog).getByLabelText('Paste or drop anything here'), { target: { value: 'TY  - JOUR\nTI  - Gibson assembly\nAU  - Gibson, Daniel\nPY  - 2009\nER  - \n' } })
    const add = await waitFor(() => {
      const b = within(dialog).getAllByRole('button').find((b) => /^Add \d|^Add$|^Add 1 paper/.test(b.textContent ?? '') && !(b as HTMLButtonElement).disabled)
      expect(b).toBeDefined()
      return b!
    })
    await user.click(add)
    await waitFor(async () => expect((await saved(storage)).map((p) => p.title)).toEqual(['Gibson assembly']))
    expect(web).not.toHaveBeenCalled()
  })

  it('files a paper under a new folder, and keeps the paper when the folder goes', async () => {
    const { storage } = await mac()
    await storage.save('projects', projectRow({ id: 'k', parent_id: null, code: 'K13', name: 'Kelch13', colour: '#ff5000', status: 'active', due_date: null, notes: null } as never) as Row)
    await storage.save('papers', paperRow(ariey()))
    const user = userEvent.setup()
    app(storage)
    const side = await screen.findByRole('complementary', { name: 'Folders and tags' })
    expect(await within(side).findByRole('button', { name: /^Kelch13.*\d$/ })).toBeInTheDocument()
    await user.click(within(side).getByRole('button', { name: /New folder/ }))
    await user.type(screen.getByLabelText('Name'), 'Reading')
    await user.click(screen.getByRole('button', { name: 'Save' }))
    await within(side).findByRole('button', { name: /^Reading/ })
    // The new folder is open, and says how to fill it.
    expect(await screen.findByText(/Drag papers here/)).toBeInTheDocument()
    await user.click(within(side).getByRole('button', { name: /^All papers/ }))
    await user.click(await screen.findByRole('row', { name: /A molecular marker/ }))
    const addTo = await screen.findByLabelText('Add to folder')
    await user.selectOptions(addTo, within(addTo).getByRole('option', { name: /Reading/ }))
    await waitFor(async () => expect((await saved(storage))[0].folders).toHaveLength(1))
    await user.click(within(side).getByRole('button', { name: /^Reading/ }))
    await user.click(await within(side).findByRole('button', { name: 'Change folder Reading' }))
    await user.click(await screen.findByRole('button', { name: 'Delete folder' }))
    await waitFor(async () => expect((await saved(storage))[0].folders).toEqual([]))
    await waitFor(async () => expect(await storage.cache.list('paper_folders')).toEqual([]))
  })

  it('deletes a view from the table, and only one you made', async () => {
    const { storage } = await mac()
    await storage.save('papers', paperRow(ariey()))
    vi.spyOn(window, 'prompt').mockReturnValue('Kelch')
    const user = userEvent.setup()
    app(storage)
    await screen.findByRole('row', { name: /A molecular marker/ })
    await user.type(screen.getByLabelText('Search papers'), 'nothing like it')
    await user.click(await screen.findByRole('button', { name: 'Save as view' }))
    const views = screen.getByRole('group', { name: 'Views' })
    expect(within(views).getByRole('button', { name: 'Kelch' })).toHaveAttribute('aria-pressed', 'true')
    expect(within(views).getAllByRole('button', { name: /^Delete the view/ })).toHaveLength(1)
    await user.click(within(views).getByRole('button', { name: 'Delete the view Kelch' }))
    expect(within(views).queryByRole('button', { name: 'Kelch' })).toBeNull()
    expect(within(views).getByRole('button', { name: 'All' })).toHaveAttribute('aria-pressed', 'true')
    expect(await screen.findByRole('row', { name: /A molecular marker/ })).toBeInTheDocument()
  })

  it('takes a deleted paper back, and removes its PDF only when it is deleted for good', async () => {
    const { storage, disk } = await mac()
    await attachPdf(storage, ariey(), new File([PDF], 'a.pdf', { type: 'application/pdf' }))
    expect(pdfs(disk)).toHaveLength(1)
    const user = userEvent.setup()
    const view = app(storage)
    await user.click(await screen.findByRole('row', { name: /A molecular marker/ }))
    await user.click(await screen.findByRole('button', { name: /^Delete/ }))
    await waitFor(async () => expect((await saved(storage))[0].deleted_at).toBeTruthy())
    expect(pdfs(disk)).toHaveLength(1)
    view.unmount()
    app(storage, '/archive')
    await user.click(await screen.findByRole('button', { name: /^Papers/ }))
    await user.click(await screen.findByRole('checkbox', { name: /A molecular marker/ }))
    await user.click(screen.getByRole('button', { name: /^Delete for good/ }))
    await waitFor(async () => expect(await saved(storage)).toEqual([]))
    await waitFor(() => expect(pdfs(disk)).toEqual([]))
  })

  it('refuses a web page that was saved as a PDF', async () => {
    const { storage, disk } = await mac()
    await expect(attachPdf(storage, ariey(), new File(['<html>'], 'a.pdf'))).rejects.toThrow('is not a PDF')
    expect(pdfs(disk)).toEqual([])
  })
})

describe('several papers at once (V2.36.0)', () => {
  const many = async () => {
    const m = await mac()
    await m.storage.save('paper_folders', { id: 'read', name: 'Reading', parent_id: null, deleted_at: null })
    await m.storage.save('paper_folders', { id: 'old', name: 'Old', parent_id: null, deleted_at: null })
    for (const [i, title] of ['Alpha', 'Beta', 'Gamma', 'Delta'].entries()) await m.storage.save('papers', paperRow(newPaper({ title, year: '2020', keywords: ['malaria'] }, { id: title, folders: ['old'], added_at: `2026-01-0${9 - i}` })))
    return m
  }
  const box = (title: string) => screen.getByRole('checkbox', { name: `Select ${title}` })
  const paper = async (storage: Storage, id: string) => (await storage.cache.get('papers', id))!.data

  it('ticks a range, moves it to a folder, and undoes that', async () => {
    const { storage } = await many()
    const user = userEvent.setup()
    app(storage)
    await screen.findByRole('row', { name: /Alpha/ })
    await user.click(box('Alpha'))
    await user.keyboard('{Shift>}')
    await user.click(box('Gamma'))
    await user.keyboard('{/Shift}')
    const bar = screen.getByRole('group', { name: 'Ticked papers' })
    expect(within(bar).getByText('3 papers selected')).toBeInTheDocument()
    expect(screen.queryByRole('complementary', { name: 'Paper details' })).toBeNull()
    await user.click(within(bar).getByRole('button', { name: 'Folder' }))
    await user.selectOptions(within(bar).getByLabelText('Folder for the ticked papers'), 'read')
    await user.click(within(bar).getByRole('button', { name: 'Move' }))
    expect(await screen.findByText(/3 papers moved to Reading/)).toBeInTheDocument()
    expect((await paper(storage, 'Beta')).folders).toEqual(['read'])
    expect((await paper(storage, 'Delta')).folders).toEqual(['old'])
    await user.click(screen.getByRole('button', { name: 'Undo' }))
    await waitFor(async () => expect((await paper(storage, 'Beta')).folders).toEqual(['old']))
  })

  it('deletes everything the table shows, and nothing a filter hides', async () => {
    const { storage } = await many()
    const user = userEvent.setup()
    app(storage)
    await screen.findByRole('row', { name: /Alpha/ })
    await user.click(screen.getByRole('checkbox', { name: 'Select all 4 papers shown' }))
    // Narrowing the table afterwards narrows what is ticked.
    await user.type(screen.getByLabelText('Search papers'), 'a')
    await user.clear(screen.getByLabelText('Search papers'))
    await user.type(screen.getByLabelText('Search papers'), 'Beta')
    expect(await screen.findByText('1 paper selected')).toBeInTheDocument()
    await user.clear(screen.getByLabelText('Search papers'))
    await user.click(box('Delta'))
    await user.click(within(screen.getByRole('group', { name: 'Ticked papers' })).getByRole('button', { name: 'Delete' }))
    expect(window.confirm).toHaveBeenLastCalledWith(expect.stringContaining('Delete 3 papers?'))
    await waitFor(async () => expect((await storage.cache.list('papers')).map((r) => r.id)).toEqual(['Delta']))
    await user.click(await screen.findByRole('button', { name: 'Undo' }))
    await waitFor(async () => expect(await storage.cache.list('papers')).toHaveLength(4))
  })

  it('adds a tag to all and takes one away', async () => {
    const { storage } = await many()
    const user = userEvent.setup()
    app(storage)
    await screen.findByRole('row', { name: /Alpha/ })
    await user.click(box('Alpha'))
    await user.click(screen.getByRole('button', { name: 'Select all 4' }))
    await user.click(screen.getByRole('button', { name: 'Tags' }))
    await user.type(screen.getByLabelText('Tag for the ticked papers'), 'thesis{Enter}')
    await waitFor(async () => expect((await saved(storage)).every((p) => (p.keywords as string[]).includes('thesis'))).toBe(true))
    await user.click(screen.getByRole('button', { name: 'Remove malaria from the ticked papers' }))
    await waitFor(async () => expect((await saved(storage)).map((p) => p.keywords)).toEqual(Array(4).fill(['thesis'])))
  })

  it('shows an icon for the papers that have a PDF', async () => {
    const { storage } = await many()
    await attachPdf(storage, ariey(), new File([PDF], 'a.pdf'))
    const user = userEvent.setup()
    app(storage)
    await user.click(await screen.findByRole('button', { name: 'Open the PDF of A molecular marker' }))
    expect(await screen.findByText('elsewhere')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Open the PDF of Alpha/ })).toBeNull()
  })
})

describe('what leaves the computer', () => {
  it('is nothing: no paper, folder, annotation, setting or PDF is sent', async () => {
    const { storage, remote, disk } = await mac()
    const p = await attachPdf(storage, ariey(), new File([PDF], 'a.pdf'))
    await storage.save('paper_folders', { id: 'f', name: 'Reading', parent_id: null, deleted_at: null })
    await storage.save('paper_marks', marksRow(p.id, [newMark('comment', 1, { x: 0, y: 0, w: 0.1, h: 0.1 }, { id: 'key', colour: '#ffe27a' }, { text: 'secret' })]))
    await storage.save('paper_settings', { id: 'papers', lookup: true })
    await storage.save('notes', { id: 'n', title: 'Sent as usual', body: '' })
    await storage.syncNow()
    await waitFor(() => expect(remote.tables.get('notes')?.size).toBe(1))
    expect([...remote.tables.keys()].filter((k) => k.startsWith('paper'))).toEqual([])
    expect(disk.lookup(`${ROOT}/papers`)).toBeDefined()
  })

  it('so the phone says where the papers are', async () => {
    app(await phone())
    expect(await screen.findByText(/Nothing of them is sent to the cloud/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Add/ })).toBeNull()
  })
})

describe('importing a library', () => {
  const rdf = `<rdf:RDF xmlns:rdf="r" xmlns:z="z" xmlns:dcterms="t" xmlns:bib="b" xmlns:dc="d" xmlns:link="l">
<bib:Article rdf:about="#1"><z:itemType>journalArticle</z:itemType><link:link rdf:resource="#2"/><dc:title>Enzymatic assembly</dc:title><dc:date>2009</dc:date></bib:Article>
<z:Attachment rdf:about="#2"><rdf:resource rdf:resource="files/2/Gibson.pdf"/><link:type>application/pdf</link:type></z:Attachment>
<bib:Article rdf:about="#3"><z:itemType>journalArticle</z:itemType><dc:title>A molecular marker</dc:title><dc:date>2014</dc:date><dc:subject>Resistance</dc:subject></bib:Article>
<z:Collection rdf:about="#c"><dc:title>Cloning</dc:title><dcterms:hasPart rdf:resource="#1"/></z:Collection></rdf:RDF>`
  const at = (path: string, text: string) => {
    const f = new File([text], path.split('/').pop()!)
    Object.defineProperty(f, 'webkitRelativePath', { value: path })
    return f
  }

  it('copies papers, folders and PDFs, and does nothing twice', async () => {
    const { storage, disk } = await mac()
    await storage.save('papers', paperRow(ariey()))
    const user = userEvent.setup()
    app(storage)
    for (const round of [1, 2]) {
      await user.click((await screen.findAllByRole('button', { name: /Import/ }))[0])
      const dialog = await screen.findByRole('dialog', { name: 'Import a library' })
      fireEvent.change(within(dialog).getByLabelText('Library folder'), { target: { files: [at('My Library/My Library.rdf', rdf), at('My Library/files/2/Gibson.pdf', PDF)] } })
      await within(dialog).findByText('What happens')
      if (round === 1) {
        await user.click(within(dialog).getByRole('button', { name: 'Import 1 paper' }))
        await user.click(await within(dialog).findByRole('button', { name: 'Done' }))
        await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
      } else expect(within(dialog).getByRole('button', { name: 'Import' })).toBeDisabled()
    }
    const papers = await saved(storage)
    const folders = await storage.cache.list('paper_folders')
    expect(folders.map((f) => f.data.name)).toEqual(['Cloning'])
    expect(papers.find((p) => p.title === 'Enzymatic assembly')).toMatchObject({ folders: [folders[0].id], year: '2009' })
    // The one that was here keeps what it had and gains only what it lacked.
    expect(papers.find((p) => p.id === 'p1')).toMatchObject({ doi: '10.1038/nature12876', journal: 'Nature' })
    expect(pdfs(disk)).toHaveLength(1)
  })
})

describe('sending a quote on', () => {
  it('starts a draft of a locked protocol and puts the quote in the chosen step', async () => {
    const { storage } = await mac()
    const draft = newProtocol('Gibson', null)
    const step = { ...newModule('text'), title: 'Mix', body: 'Mix it.' } as never
    await storage.save('protocol_versions', versionRow({ ...draft, modules: [step], locked: true, version_no: 1 }))
    const mark = newMark('highlight', 3, { x: 0, y: 0, w: 0.1, h: 0.1 }, { id: 'key', colour: '#ffe27a' }, { quote: 'Incubate at 50 °C for 15 min' })
    const sent = vi.fn()
    const user = userEvent.setup()
    render(
      <StorageProvider storage={storage}>
        <MemoryRouter>
          <SendTo paper={ariey()} mark={mark} onClose={() => undefined} onSent={sent} />
        </MemoryRouter>
      </StorageProvider>,
    )
    await user.selectOptions(await screen.findByLabelText('Protocol'), await screen.findByRole('option', { name: 'Gibson' }))
    await user.selectOptions(screen.getByLabelText('Step'), screen.getByRole('option', { name: /Mix/ }))
    await user.click(screen.getByRole('button', { name: 'Send' }))
    await waitFor(() => expect(sent).toHaveBeenCalled())
    const versions = (await storage.cache.list('protocol_versions')).map((r) => toVersion(r.data))
    expect(versions).toHaveLength(2)
    const next = versions.find((v) => !v.locked)!
    expect(next.modules.map((m) => m.type)).toEqual(['text', 'callout'])
    expect(JSON.stringify(next.modules[1])).toContain('Incubate at 50 °C for 15 min')
    expect(JSON.stringify(next.modules[1])).toContain('Ariey')
    expect(versions.find((v) => v.locked)!.modules).toHaveLength(1)
  })
})

describe('settings', () => {
  it('choose which columns the table shows', async () => {
    const { storage } = await mac()
    await storage.save('papers', paperRow(ariey()))
    const user = userEvent.setup()
    const view = app(storage, '/settings/papers')
    const box = (await screen.findAllByRole('checkbox', { name: /Journal/ }))[0] as HTMLInputElement
    const was = box.checked
    await user.click(box)
    view.unmount()
    app(storage)
    await screen.findByRole('table')
    expect(!!screen.queryByRole('columnheader', { name: /Journal/ })).toBe(!was)
  })

  it('hold the instruments, which had a tab before', async () => {
    const { storage } = await mac()
    app(storage, '/settings/instruments')
    expect(await screen.findByRole('heading', { level: 1, name: 'Instruments' })).toBeInTheDocument()
  })
})
