import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { today } from '../../src/domain/calendar'
import { CalendarPage } from '../../src/plan/CalendarPage'
import { TodosPage } from '../../src/plan/TodosPage'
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

function app(storage: Storage, path = '/calendar') {
  return render(
    <StorageProvider storage={storage}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/calendar" element={<CalendarPage />} />
          <Route path="/todos" element={<TodosPage />} />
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

  it('the day view shows one day; to-dos due that day sit at the top once switched on, never the ticked ones', async () => {
    localStorage.removeItem('axolotl:calendar-todos')
    const m = await mac()
    const user = userEvent.setup()
    const { unmount } = app(m.storage, '/todos')

    await user.click(await screen.findByRole('button', { name: 'Add a to-do to Today' }))
    await user.type(screen.getByLabelText('New to-do for Today'), 'Order FBS{Enter}')
    await screen.findByLabelText('Order FBS')
    await user.type(screen.getByLabelText('New to-do for Today'), 'Thaw cells{Enter}')
    await user.click(await screen.findByLabelText('Thaw cells'))
    // V2.10.0: a to-do ticked off stays on the list, struck through, for a day.
    await waitFor(() => expect(screen.getByLabelText('Thaw cells').closest('.todo-row')).toHaveClass('done'))
    unmount()

    app(m.storage, '/calendar?view=day')
    const cols = await waitFor(() => {
      const c = [...document.querySelectorAll<HTMLElement>('.hg-top')]
      expect(c).toHaveLength(1)
      return c
    })
    // Off by default.
    expect(within(cols[0]).queryByText('Order FBS')).not.toBeInTheDocument()
    await user.click(screen.getByRole('checkbox', { name: 'To-dos' }))
    expect(await within(cols[0]).findByText('Order FBS')).toBeInTheDocument()
    expect(within(cols[0]).queryByText('Thaw cells')).not.toBeInTheDocument()
    localStorage.removeItem('axolotl:calendar-todos')
  })

  it('a timed entry sits at its hour and is as tall as it is long', async () => {
    const m = await mac()
    const user = userEvent.setup()
    app(m.storage, '/calendar?view=day')

    await user.click(await screen.findByRole('button', { name: 'New entry' }))
    await user.type(screen.getByLabelText('What'), 'Western blot')
    fireEvent.change(screen.getByLabelText('Starts'), { target: { value: '13:00' } })
    await user.clear(screen.getByLabelText('Length'))
    await user.type(screen.getByLabelText('Length'), '1h 30')
    await user.click(screen.getByRole('button', { name: 'Save' }))
    await screen.findByText('Western blot')
    const box = document.querySelector<HTMLElement>('.hg-ev')!
    // The grid starts at 06:00: the night is cut off unless it is asked for.
    expect(box.style.top).toBe(`${(13 - 6) * 48}px`)
    expect(box.style.height).toBe(`${1.5 * 48 - 2}px`)
    expect(screen.getByText('13:00–14:30')).toBeInTheDocument()
  })

  it('the night is cut off, an entry in it is counted, and Night hours shows it', async () => {
    const m = await mac()
    const user = userEvent.setup()
    app(m.storage, '/calendar?view=day')
    await user.click(await screen.findByRole('button', { name: 'New entry' }))
    await user.type(screen.getByLabelText('What'), 'Late flask check')
    fireEvent.change(screen.getByLabelText('Starts'), { target: { value: '23:00' } })
    await user.click(screen.getByRole('button', { name: 'Save' }))
    const note = await screen.findByRole('button', { name: /1 entry is between 22:00 and 06:00/ })
    expect(screen.queryByText('Late flask check')).toBeNull()
    await user.click(note)
    expect(await screen.findByText('Late flask check')).toBeInTheDocument()
    expect(screen.getByRole('checkbox', { name: 'Night hours' })).toBeChecked()
    expect(document.querySelector<HTMLElement>('.hg-ev')!.style.top).toBe(`${23 * 48}px`)
    await user.click(screen.getByRole('checkbox', { name: 'Night hours' }))
  })

  it('the month view shows the whole month and opens a day', async () => {
    const m = await mac()
    const user = userEvent.setup()
    app(m.storage, '/calendar?view=month&day=2026-12-10')
    const grid = await screen.findByRole('grid', { name: 'December 2026' })
    expect(within(grid).getAllByRole('gridcell')).toHaveLength(42)
    await user.click(within(grid).getByRole('button', { name: /Thursday 24 December/ }))
    expect(await screen.findByText('Thursday 24 December')).toBeInTheDocument()
  })

  it('to-dos are grouped like a diary and can be added straight onto a day', async () => {
    const m = await mac()
    const user = userEvent.setup()
    app(m.storage, '/todos')

    await user.click(await screen.findByRole('button', { name: 'Add a to-do to Tomorrow' }))
    await user.type(screen.getByLabelText('New to-do for Tomorrow'), 'Thaw cells{Enter}')
    const tomorrow = await screen.findByRole('region', { name: 'Tomorrow' })
    expect(await within(tomorrow).findByText('Thaw cells')).toBeInTheDocument()
    const files = await waitFor(() => {
      const f = m.files('todos')
      expect(f).toHaveLength(1)
      return f
    })
    const due = new Date()
    due.setDate(due.getDate() + 1)
    expect(m.json(`todos/${files[0]}`).due).toBe(`${due.getFullYear()}-${String(due.getMonth() + 1).padStart(2, '0')}-${String(due.getDate()).padStart(2, '0')}`)

    // Search hides the empty days.
    await user.type(screen.getByLabelText('Search to-dos'), 'thaw')
    expect(screen.queryByRole('region', { name: 'Today' })).not.toBeInTheDocument()
    expect(screen.getByRole('region', { name: 'Tomorrow' })).toBeInTheDocument()
  })

  it('Today merges what is planned with what is overdue', async () => {
    const m = await mac()
    const user = userEvent.setup()
    const { unmount } = app(m.storage)

    await user.click(await screen.findByRole('button', { name: 'New entry' }))
    await user.type(screen.getByLabelText('What'), 'Microscope booked')
    fireEvent.change(screen.getByLabelText('Starts'), { target: { value: '09:30' } })
    await user.click(screen.getByRole('button', { name: 'Save' }))
    // The save is a round trip through the cache; without waiting for the
    // entry to appear, the unmount below can race it.
    await screen.findByText('Microscope booked')
    await m.storage.save('tasks', { id: crypto.randomUUID(), project_id: null, experiment_ref: null, title: 'Chase the order', due: '2026-01-05', done: false, done_at: null, notes: null, deleted_at: null })
    unmount()

    app(m.storage, '/today')
    expect(await screen.findByText('Microscope booked')).toBeInTheDocument()
    expect(screen.getByText('09:30')).toBeInTheDocument()
    // The to-dos arrive from the cache in a second render, so this waits too.
    const late = await screen.findByText('2026-01-05')
    expect(late.className).toContain('late')
  })
})
