import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { today } from '../../src/domain/calendar'
import { PlanPage } from '../../src/plan/PlanPage'
import { TodayPage } from '../../src/pages/TodayPage'
import { LocalCache } from '../../src/storage/cache'
import { FolderStore } from '../../src/storage/folder/folderStore'
import { Storage } from '../../src/storage/storage'
import { StorageProvider } from '../../src/storage/StorageProvider'
import { MemoryRemote } from '../../src/storage/sync/memoryRemote'
import { FakeDirHandle, FakeDisk, memoryHandleStore } from '../fakes/fakeFs'
import { quietSync } from '../fakes/quietSync'

// The calendar screens against real storage, on a Mac with a (fake) folder.

let n = 0
const ROOT = 'iCloud/Axolotl'

async function mac() {
  const disk = new FakeDisk()
  disk.mkdir(ROOT)
  const folder = new FolderStore(memoryHandleStore(), { supported: true, picker: async () => new FakeDirHandle(disk, ROOT), newId: () => 'lab' })
  const storage = new Storage(await LocalCache.open(`ui-plan-${n++}`), folder, new MemoryRemote())
  await folder.connect()
  await quietSync(storage)
  const files = (dir: string) => [...((disk.lookup(`${ROOT}/${dir}`) as { children?: Map<string, unknown> })?.children?.keys() ?? [])]
  const json = (path: string) => JSON.parse(disk.read(`${ROOT}/${path}`)!)
  return { storage, files, json }
}

function app(storage: Storage, path = '/plan') {
  return render(
    <StorageProvider storage={storage}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/plan" element={<PlanPage />} />
          <Route path="/today" element={<TodayPage />} />
        </Routes>
      </MemoryRouter>
    </StorageProvider>,
  )
}

describe('calendar and to-dos', () => {
  it('a weekly entry is one record and shows on every chosen day', async () => {
    const m = await mac()
    const user = userEvent.setup()
    app(m.storage)

    await user.click(await screen.findByRole('button', { name: 'New entry' }))
    await user.type(screen.getByLabelText('What'), 'Split cultures')
    await user.click(screen.getByLabelText('Repeats'))
    await user.click(screen.getByRole('button', { name: 'Mon' }))
    await user.click(screen.getByRole('button', { name: 'Thu' }))
    await user.click(screen.getByRole('button', { name: 'Save' }))

    // The series starts on the entry's own day, so the first whole week with
    // both weekdays in it is the next one.
    await user.click(screen.getByRole('button', { name: 'Next week' }))
    expect(await screen.findAllByText('Split cultures')).toHaveLength(2)

    // One file on disk, not one per occurrence.
    const files = m.files('calendar')
    expect(files).toHaveLength(1)
    expect(m.json(`calendar/${files[0]}`)).toMatchObject({ title: 'Split cultures', rrule: 'FREQ=WEEKLY;BYDAY=MO,TH' })
  })

  it('skipping one occurrence leaves the rest of the series alone', async () => {
    const m = await mac()
    const user = userEvent.setup()
    app(m.storage)

    await user.click(await screen.findByRole('button', { name: 'New entry' }))
    await user.type(screen.getByLabelText('What'), 'Feed parasites')
    await user.click(screen.getByLabelText('Repeats'))
    await user.click(screen.getByRole('button', { name: 'Save' }))
    // Weekly with no weekday picked: the start day only, so once in this week.
    expect(await screen.findAllByText('Feed parasites')).toHaveLength(1)

    await user.click(screen.getByRole('button', { name: /^Skip Feed parasites/ }))
    await waitFor(() => expect(screen.queryByText('Feed parasites')).not.toBeInTheDocument())

    const files = m.files('calendar')
    expect(files).toHaveLength(1)
    expect(m.json(`calendar/${files[0]}`).exdates).toEqual([today()])
  })

  it('the day view shows one day, and a to-do due that day sits with it', async () => {
    const m = await mac()
    const user = userEvent.setup()
    app(m.storage)

    await user.type(await screen.findByLabelText('New to-do'), 'Order FBS')
    await user.type(screen.getByLabelText('Due date'), today())
    await user.click(screen.getByRole('button', { name: 'Add' }))
    await screen.findByLabelText('Order FBS')

    await user.click(screen.getByRole('tab', { name: 'Day' }))
    const cols = [...document.querySelectorAll<HTMLElement>('.cal-col')]
    expect(cols).toHaveLength(1)
    expect(within(cols[0]).getByText(/Order FBS/)).toBeInTheDocument()
  })

  it('Today merges what is planned with what is overdue', async () => {
    const m = await mac()
    const user = userEvent.setup()
    const { unmount } = app(m.storage)

    await user.click(await screen.findByRole('button', { name: 'New entry' }))
    await user.type(screen.getByLabelText('What'), 'Microscope booked')
    await user.type(screen.getByLabelText('Time'), '09:30')
    await user.click(screen.getByRole('button', { name: 'Save' }))
    // The save is a round trip through the cache; without waiting for the
    // entry to appear, the unmount below can race it.
    await screen.findByText('Microscope booked')

    await user.type(screen.getByLabelText('New to-do'), 'Chase the order')
    await user.type(screen.getByLabelText('Due date'), '2026-01-05')
    await user.click(screen.getByRole('button', { name: 'Add' }))
    await screen.findByLabelText('Chase the order')
    unmount()

    app(m.storage, '/today')
    expect(await screen.findByText('Microscope booked')).toBeInTheDocument()
    expect(screen.getByText('09:30')).toBeInTheDocument()
    // The to-dos arrive from the cache in a second render, so this waits too.
    const late = await screen.findByText('2026-01-05')
    expect(late.className).toContain('late')
  })
})
