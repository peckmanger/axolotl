import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { CalcPage } from '../../src/calc/CalcPage'
import { newModule, type ReagentModule } from '../../src/domain/modules'
import { newProtocol, versionRow } from '../../src/domain/protocols'
import { lotRow, newLot, newReagent, reagentRow, toLot } from '../../src/domain/reagents'
import { newRun, toEntry } from '../../src/domain/runs'
import { ReagentPage, ReagentsPage } from '../../src/reagents/ReagentsPage'
import { RunPage } from '../../src/runs/RunPage'
import { LocalCache } from '../../src/storage/cache'
import { FolderStore } from '../../src/storage/folder/folderStore'
import type { Row } from '../../src/storage/kinds'
import { Storage } from '../../src/storage/storage'
import { StorageProvider } from '../../src/storage/StorageProvider'
import { MemoryRemote } from '../../src/storage/sync/memoryRemote'
import { memoryHandleStore } from '../fakes/fakeFs'

// The reagent shelf on the phone: lots and expiry, picking a lot during a
// run, and the molarity calculator finding a molar mass by name.

let n = 0
const day = (offset: number) => {
  const d = new Date()
  d.setDate(d.getDate() + offset)
  const p = (x: number) => String(x).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}

async function phone() {
  const folder = new FolderStore(memoryHandleStore(), { supported: false, picker: async () => Promise.reject(new Error()) })
  const storage = new Storage(await LocalCache.open(`reagents-${n++}`), folder, new MemoryRemote())
  await storage.start()
  return storage
}

function app(storage: Storage | null, path: string) {
  const routes = (
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/reagents" element={<ReagentsPage />} />
        <Route path="/reagents/:id" element={<ReagentPage />} />
        <Route path="/runs/:id" element={<RunPage />} />
        <Route path="/calc/:id" element={<CalcPage />} />
      </Routes>
    </MemoryRouter>
  )
  return render(storage ? <StorageProvider storage={storage}>{routes}</StorageProvider> : routes)
}

beforeEach(() => {
  vi.spyOn(window, 'confirm').mockReturnValue(true)
})

it('the molarity calculator fills in the molar mass from a name', async () => {
  const user = userEvent.setup()
  app(null, '/calc/molarity')
  await user.type(await screen.findByLabelText('Compound'), 'NaCl')
  await user.click(await screen.findByRole('option', { name: /Sodium chloride/ }))
  expect(screen.getByLabelText('Molecular weight')).toHaveValue('58.44')
  expect(await screen.findByText(/Weigh 5.84 g Sodium chloride/)).toBeInTheDocument()
})

it('lists lots that are about to expire, and opens a new bottle', async () => {
  const storage = await phone()
  const r = newReagent('HEPES', { supplier: 'Sigma' })
  await storage.save('reagents', reagentRow(r) as Row)
  const soon = newLot(r, day(0), { lot_no: 'SOON1', expires_on: day(5) })
  await storage.save('reagent_lots', lotRow(soon) as Row)
  await storage.save('reagent_lots', lotRow(newLot(r, day(0), { lot_no: 'LATER', expires_on: day(400) })) as Row)
  const user = userEvent.setup()
  app(storage, '/reagents')
  expect(await screen.findByText('expires in 5 days')).toBeInTheDocument()
  await user.click(screen.getByRole('tab', { name: /Expiring/ }))
  expect(screen.getByText(/Lot SOON1/)).toBeInTheDocument()
  expect(screen.queryByText(/Lot LATER/)).not.toBeInTheDocument()

  await user.click(screen.getByRole('link', { name: /HEPES/ }))
  const openIt = await screen.findAllByRole('button', { name: 'Open it' })
  await user.click(openIt[0])
  await waitFor(async () => expect(toLot((await storage.cache.get('reagent_lots', soon.id))!.data).status).toBe('in_use'))
})

it('a run records the lot used at a reagent step, and an expired one as a deviation', async () => {
  const storage = await phone()
  const r = newReagent('Sodium chloride', { supplier: 'Sigma', catalogue_no: 'S7653' })
  const good = newLot(r, day(0), { lot_no: 'GOOD', expires_on: day(300) })
  const old = newLot(r, day(0), { lot_no: 'OLD', expires_on: day(-3), status: 'in_use' })
  await storage.save('reagents', reagentRow(r) as Row)
  await storage.save('reagent_lots', lotRow(good) as Row)
  await storage.save('reagent_lots', lotRow(old) as Row)
  const step = { ...(newModule('reagent') as ReagentModule), name: 'Sodium chloride', amount: '5', unit: 'g', reagentId: r.id }
  const v = { ...newProtocol('Buffer A', null), locked: true, modules: [step] }
  const run = newRun(v, null)
  await storage.cache.applyRemote('protocol_versions', [{ ...versionRow(v), updated_at: new Date().toISOString() } as never])
  await storage.save('runs', run as unknown as Row)

  const user = userEvent.setup()
  app(storage, `/runs/${run.id}`)
  const lots = await screen.findByRole('group', { name: 'Lots of Sodium chloride' })
  await user.click(within(lots).getByRole('button', { name: /Lot GOOD/ }))
  expect(await screen.findByText('Lot GOOD (Sigma, S7653) · expires ' + day(300))).toBeInTheDocument()
  // Opening an unopened bottle at the bench marks it open.
  // The save goes through the folder mirror and the sync queue; on a busy CI
  // runner that takes longer than waitFor's default second.
  await waitFor(async () => expect(toLot((await storage.cache.get('reagent_lots', good.id))!.data).status).toBe('in_use'), { timeout: 8000 })

  await user.click(screen.getByRole('button', { name: 'Change' }))
  await user.click(within(screen.getByRole('group', { name: 'Lots of Sodium chloride' })).getByRole('button', { name: /Lot OLD/ }))
  await waitFor(async () => {
    const entries = (await storage.cache.list('run_entries')).map((e) => toEntry(e.data))
    expect(entries.filter((e) => e.body.kind === 'lot').map((e) => e.lot_id)).toEqual(expect.arrayContaining([good.id, old.id]))
    expect(entries.find((e) => e.kind === 'deviation')?.body.text).toMatch(/used lot OLD, past its date/)
  }, { timeout: 8000 })
}, 40_000)
