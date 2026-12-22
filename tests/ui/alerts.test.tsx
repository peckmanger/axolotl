import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { backupReminder, LAST_BACKUP_KEY } from '../../src/domain/backup'
import { newTask, taskRow, toggleTask } from '../../src/domain/tasks'
import { clearAlert, clearedAlerts, forgetPassed, resetClearedAlertsForTests, restoreAlerts } from '../../src/lib/clearedAlerts'
import { Alerts } from '../../src/shell/Alerts'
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

// "Needs you" in the sidebar (V2.30.1): a line goes when the thing is done,
// and a right-click clears it before that.

let n = 0
const ROOT = 'iCloud/Axolotl'

async function mac() {
  const disk = new FakeDisk()
  disk.mkdir(ROOT)
  const folder = new FolderStore(memoryHandleStore(), { supported: true, picker: async () => new FakeDirHandle(disk, ROOT), newId: () => 'lab' })
  const storage = new Storage(await LocalCache.open(`ui-alerts-${n++}`), folder, new MemoryRemote())
  await folder.connect()
  await quietSync(storage)
  return storage
}

const app = (storage: Storage) =>
  render(
    <StorageProvider storage={storage}>
      <MemoryRouter>
        <TabsProvider>
          <Alerts />
          <ContextMenu />
        </TabsProvider>
      </MemoryRouter>
    </StorageProvider>,
  )

beforeEach(() => {
  localStorage.clear()
  resetClearedAlertsForTests()
})

it('drops the backup line the moment a backup is made', async () => {
  const storage = await mac()
  app(storage)
  expect(await screen.findByText(/Backup due/)).toBeInTheDocument()
  await act(() => storage.cache.setMeta(LAST_BACKUP_KEY, new Date().toISOString()))
  await waitFor(() => expect(screen.queryByText(/Backup due/)).not.toBeInTheDocument())
})

it('clears a line with a right-click, and shows it again when something new joins', async () => {
  const storage = await mac()
  await storage.cache.setMeta(LAST_BACKUP_KEY, new Date().toISOString())
  const first = newTask('Order tips', null, '2026-01-01')
  await storage.save('tasks', taskRow(first) as unknown as Row)
  const user = userEvent.setup()
  app(storage)

  fireEvent.contextMenu(await screen.findByText('1 to-do overdue'))
  await user.click(await screen.findByRole('menuitem', { name: 'Clear' }))
  await waitFor(() => expect(screen.queryByText('1 to-do overdue')).not.toBeInTheDocument())

  const second = newTask('Thaw line', null, '2026-01-02')
  await act(async () => void (await storage.save('tasks', taskRow(second) as unknown as Row)))
  expect(await screen.findByText('2 to-dos overdue')).toBeInTheDocument()

  // Ticking off the new one leaves only what was cleared.
  await act(async () => void (await storage.save('tasks', taskRow(toggleTask(second)) as unknown as Row)))
  await waitFor(() => expect(screen.queryByText(/overdue/)).not.toBeInTheDocument())
})

it('remembers cleared things across a reload, but not a broken sync', () => {
  clearAlert({ about: ['todo:a:2026-01-01'] })
  clearAlert({ about: ['sync'], passing: true })
  expect([...clearedAlerts()]).toEqual(['todo:a:2026-01-01', 'sync'])
  resetClearedAlertsForTests()
  expect([...clearedAlerts()]).toEqual(['todo:a:2026-01-01'])

  // Within a visit it stays cleared while broken, and is forgotten once well.
  clearAlert({ about: ['sync'], passing: true })
  forgetPassed(new Set(['sync']))
  expect(clearedAlerts().has('sync')).toBe(true)
  forgetPassed(new Set())
  expect(clearedAlerts().has('sync')).toBe(false)

  restoreAlerts()
  expect(clearedAlerts().size).toBe(0)
})

it('asks for a backup again an interval after the reminder was cleared', () => {
  const last = '2026-01-01T00:00:00.000Z'
  const at = (d: string) => backupReminder(last, new Date(`${d}T00:00:00Z`), 30)
  expect(at('2026-02-01')).toBe(at('2026-02-20'))
  expect(at('2026-03-10')).not.toBe(at('2026-02-01'))
  expect(backupReminder('2026-02-02T00:00:00.000Z', new Date('2026-03-10T00:00:00Z'), 30)).not.toBe(at('2026-03-10'))
})
