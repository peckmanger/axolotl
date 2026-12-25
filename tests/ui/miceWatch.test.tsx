import { useState } from 'react'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { cageRow, mouseRow, newCage, newMouse } from '../../src/domain/mice'
import { newReading, readingRow } from '../../src/domain/miceWatch'
import { MousePage } from '../../src/mice/MousePages'
import { MouseReminders } from '../../src/mice/MouseReminders'
import { MiceEditor, MiceView } from '../../src/mice/MiceStep'
import { newModule, type MiceModule } from '../../src/domain/modules'
import { mouseEventId } from '../../src/domain/miceCalendar'
import { MouseSettings } from '../../src/settings/MouseSettings'
import { resetMouseRulesForTests } from '../../src/lib/mouseStore'
import { LocalCache } from '../../src/storage/cache'
import { FolderStore } from '../../src/storage/folder/folderStore'
import { Storage } from '../../src/storage/storage'
import { StorageProvider } from '../../src/storage/StorageProvider'
import { MemoryRemote } from '../../src/storage/sync/memoryRemote'
import type { Row } from '../../src/storage/kinds'
import { FakeDirHandle, FakeDisk, memoryHandleStore } from '../fakes/fakeFs'
import { quietSync } from '../fakes/quietSync'

// A mouse on a study, through the screens (V2.M2.0): its counts, the endpoint
// warning, the tail bleeds and the discard log.

let n = 0
const ROOT = 'iCloud/Axolotl'
const row = (x: object) => x as Row

async function mac() {
  const disk = new FakeDisk()
  disk.mkdir(ROOT)
  const folder = new FolderStore(memoryHandleStore(), { supported: true, picker: async () => new FakeDirHandle(disk, ROOT), newId: () => 'lab' })
  const storage = new Storage(await LocalCache.open(`ui-micewatch-${n++}`), folder, new MemoryRemote())
  await folder.connect()
  await quietSync(storage)
  return storage
}

/** One mouse on a study, with as many counts as asked for. */
async function studied(storage: Storage, counts: number[] = [], fields = {}) {
  const cage = newCage(1, { location: 'Rack 2' })
  await storage.save('mouse_cages', row(cageRow(cage)))
  const mouse = newMouse(7, { cage_id: cage.id, marking: 1, status: 'study', infected_on: '2026-12-18', ...fields })
  await storage.save('mice', row(mouseRow(mouse)))
  const day0 = Date.parse('2026-12-19T09:00:00.000Z')
  for (const [i, value] of counts.entries())
    await storage.save('mouse_readings', row(readingRow(newReading(mouse.id, 'parasitaemia', { parasitaemia: value }, new Date(day0 + i * 86400000)))))
  return mouse
}

function app(storage: Storage, path: string) {
  return render(
    <StorageProvider storage={storage}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/mice/:id" element={<MousePage />} />
          <Route path="/settings/mice" element={<MouseSettings />} />
          <Route path="*" element={<p>elsewhere</p>} />
        </Routes>
      </MemoryRouter>
    </StorageProvider>,
  )
}

/** Clicks a button until what it does has happened: a save disables it in between. */
async function clickUntil(user: ReturnType<typeof userEvent.setup>, button: string | RegExp, done: () => unknown) {
  await waitFor(
    async () => {
      await user.click(screen.getByRole('button', { name: button }))
      done()
    },
    { timeout: 15000 },
  )
}

beforeEach(() => {
  resetMouseRulesForTests()
  localStorage.clear()
})

describe('the counts on a mouse\u2019s page', () => {
  it('says there are none yet, and offers to add one', async () => {
    const storage = await mac()
    const mouse = await studied(storage)
    app(storage, `/mice/${mouse.id}`)
    expect(await screen.findByRole('heading', { name: 'Parasitaemia' })).toBeTruthy()
    expect(screen.getByText('No counts yet.')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Add count' })).toBeTruthy()
  })

  it('writes a count that cannot then be changed', async () => {
    const user = userEvent.setup()
    const storage = await mac()
    const mouse = await studied(storage)
    app(storage, `/mice/${mouse.id}`)
    await screen.findByRole('heading', { name: 'Parasitaemia' })
    await user.type(screen.getByLabelText('Count %'), '2.5')
    await clickUntil(user, 'Add count', () => expect(screen.getAllByText(/2\.50 %/).length).toBeGreaterThan(0))
    const saved = await storage.list('mouse_readings')
    expect(saved).toHaveLength(1)
    expect(saved[0].data.parasitaemia).toBe(2.5)
  })

  it('shows the counts and the estimate, and draws the curve', async () => {
    const storage = await mac()
    const mouse = await studied(storage, [1, 2, 4])
    app(storage, `/mice/${mouse.id}`)
    await screen.findByRole('heading', { name: 'Parasitaemia' })
    await waitFor(() => expect(screen.getAllByText(/4\.00 %/).length).toBeGreaterThan(0))
    await waitFor(() => expect(screen.getByRole('img', { name: /Growth curve/ })).toBeTruthy())
  })

  it('warns when the last count is at or above the endpoint', async () => {
    const storage = await mac()
    const mouse = await studied(storage, [10, 25])
    app(storage, `/mice/${mouse.id}`)
    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toContain('endpoint of 20 %')
    expect(alert.textContent).toContain('come off the study')
  })

  it('takes the endpoint set on the mouse itself over the one in Settings', async () => {
    const storage = await mac()
    const mouse = await studied(storage, [3], { endpoint_percent: 2 })
    app(storage, `/mice/${mouse.id}`)
    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toContain('endpoint of 2 %')
  })
})

describe('tail bleeds', () => {
  it('counts the first one from the day it was infected', async () => {
    const storage = await mac()
    const mouse = await studied(storage)
    app(storage, `/mice/${mouse.id}`)
    expect(await screen.findByRole('heading', { name: 'Tail bleeds' })).toBeTruthy()
    expect(screen.getByText(/counted from the day it was infected|due/)).toBeTruthy()
  })

  it('records one, and then counts from it', async () => {
    const user = userEvent.setup()
    const storage = await mac()
    const mouse = await studied(storage)
    app(storage, `/mice/${mouse.id}`)
    await screen.findByRole('heading', { name: 'Tail bleeds' })
    await user.type(screen.getByLabelText('Blood taken µL'), '20')
    await clickUntil(user, 'Record a bleed', () => expect(screen.getByText(/20 µL/)).toBeTruthy())
    const saved = await storage.list('mouse_readings')
    expect(saved[0].data.kind).toBe('bleed')
  })

  it('says when a transfected mouse can be used again', async () => {
    const storage = await mac()
    const mouse = await studied(storage, [], { transfected: true, infected_on: '2026-10-01' })
    app(storage, `/mice/${mouse.id}`)
    await screen.findByRole('heading', { name: 'Tail bleeds' })
    expect(screen.getByText(/can be used again/)).toBeTruthy()
  })
})

describe('the discard log', () => {
  it('starts empty and takes a line that ends the mouse\u2019s stay', async () => {
    const user = userEvent.setup()
    const storage = await mac()
    const mouse = await studied(storage)
    app(storage, `/mice/${mouse.id}`)
    expect(await screen.findByRole('heading', { name: 'Discard log' })).toBeTruthy()
    expect(screen.getByText(/still in the colony/)).toBeTruthy()
    await user.click(screen.getByRole('button', { name: 'Record the discard' }))
    await user.type(screen.getByLabelText('Reason'), 'Reached the endpoint')
    await user.type(screen.getByLabelText('Method'), 'Schedule 1')
    await user.type(screen.getByLabelText('Approval or licence number'), 'PPL 70/1234')
    await user.click(screen.getByRole('button', { name: 'Record it' }))
    await screen.findByText('Reached the endpoint', { exact: true })
    const log = await storage.list('mouse_discards')
    expect(log).toHaveLength(1)
    expect(log[0].data.approval_ref).toBe('PPL 70/1234')
    // The mouse leaves the colony and its cage, keeping its number. The line
    // is on the page before the save has finished writing the mouse, so wait
    // for the record rather than reading it straight away.
    await waitFor(async () => {
      const saved = (await storage.list('mice')).find((r) => r.id === mouse.id)!
      expect(saved.data.status).toBe('left')
      expect(saved.data.cage_id).toBeNull()
    })
  })

  it('adds a correction as a second line, leaving the first as it was', async () => {
    const user = userEvent.setup()
    const storage = await mac()
    const mouse = await studied(storage)
    app(storage, `/mice/${mouse.id}`)
    await screen.findByRole('heading', { name: 'Discard log' })
    await user.click(screen.getByRole('button', { name: 'Record the discard' }))
    await user.type(screen.getByLabelText('Reason'), 'Reached the endpoint')
    await user.type(screen.getByLabelText('Method'), 'Schedule 1')
    await user.click(screen.getByRole('button', { name: 'Record it' }))
    await screen.findByText('Reached the endpoint', { exact: true })
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Record it' })).toBeNull())
    await user.click(screen.getByRole('button', { name: 'Add a correction' }))
    const reason = screen.getByLabelText('Reason') as HTMLInputElement
    await user.clear(reason)
    await user.type(reason, 'Reached the endpoint at 21 %')
    await user.click(screen.getByRole('button', { name: 'Add the correction' }))
    await screen.findByText('Reached the endpoint at 21 %', { exact: true })
    const log = await storage.list('mouse_discards')
    expect(log).toHaveLength(2)
    expect(log.some((r) => r.data.corrects)).toBe(true)
    expect(screen.getByText('Reached the endpoint', { exact: true })).toBeTruthy()
  })
})

describe('Settings \u2192 Mouse House', () => {
  it('saves the endpoint, the bleed interval and the weeks before reuse', async () => {
    const user = userEvent.setup()
    const storage = await mac()
    app(storage, '/settings/mice')
    await screen.findByRole('heading', { name: 'Mouse House' })
    const endpoint = screen.getByLabelText('Endpoint parasitaemia (%)') as HTMLInputElement
    await user.clear(endpoint)
    await user.type(endpoint, '5')
    await waitFor(async () => {
      const saved = (await storage.list('user_settings')).find((r) => r.data.key === 'mouse_rules')
      expect((saved?.data.value as { rules: { endpointPercent: number } }).rules.endpointPercent).toBe(5)
    })
    const weeks = screen.getByLabelText('Reusable after (weeks)') as HTMLInputElement
    await user.clear(weeks)
    await user.type(weeks, '8')
    await waitFor(async () => {
      const saved = (await storage.list('user_settings')).find((r) => r.data.key === 'mouse_rules')
      expect((saved?.data.value as { rules: { reuseWeeks: number } }).rules.reuseWeeks).toBe(8)
    })
  })

  it('can turn the endpoint warning off', async () => {
    const user = userEvent.setup()
    const storage = await mac()
    app(storage, '/settings/mice')
    await screen.findByRole('heading', { name: 'Mouse House' })
    await user.click(screen.getByLabelText('Warn when a mouse is at or above its endpoint'))
    await waitFor(async () => {
      const saved = (await storage.list('user_settings')).find((r) => r.data.key === 'mouse_rules')
      expect((saved?.data.value as { rules: { warnEndpoint: boolean } }).rules.warnEndpoint).toBe(false)
    })
  })
})

describe('the mouse calendar', () => {
  it('puts the next bleed on the calendar while the experiment runs, and takes it off when it stops', async () => {
    const storage = await mac()
    const mouse = await studied(storage, [], { experiment_ref: 'exp-1' })
    const experiment = {
      id: 'exp-1',
      project_id: 'p1',
      code: '0001',
      name: 'Berghei study',
      status: 'running',
      planned_date: null,
      protocol_template_id: null,
      notes: null,
      results: '',
      settings: {},
      deleted_at: null,
    }
    await storage.save('experiments', experiment as unknown as Row)
    render(
      <StorageProvider storage={storage}>
        <MouseReminders />
      </StorageProvider>,
    )
    await waitFor(async () => {
      const entry = (await storage.list('calendar_events')).find((r) => r.id === mouseEventId(mouse.id))
      expect(entry?.data.title).toContain('M-0007')
    })
    // The experiment finishes: the entry goes.
    await storage.save('experiments', { ...experiment, status: 'done' } as unknown as Row)
    await waitFor(async () => {
      const entry = (await storage.list('calendar_events')).find((r) => r.id === mouseEventId(mouse.id))
      // Gone from the list, or still there and marked as removed.
      expect(entry === undefined || !!entry.data.deleted_at).toBe(true)
    })
  })
})

describe('the Mice element in a protocol', () => {
  const element = (): MiceModule => newModule('mice') as MiceModule

  it('offers the colony, takes one, and shows it in the step', async () => {
    const user = userEvent.setup()
    const storage = await mac()
    const mouse = await studied(storage)
    let current = element()
    const Harness = () => {
      const [m, setM] = useState(current)
      current = m
      return (
        <>
          <MiceEditor m={m} onChange={setM} />
          <MiceView m={m} />
        </>
      )
    }
    render(
      <StorageProvider storage={storage}>
        <MemoryRouter>
          <Harness />
        </MemoryRouter>
      </StorageProvider>,
    )
    await waitFor(() => expect((screen.getByLabelText('Mice') as HTMLSelectElement).options.length).toBe(2))
    await user.selectOptions(screen.getByLabelText('Mice'), mouse.id)
    expect(current.mouseIds).toEqual([mouse.id])
    await waitFor(() => expect(screen.getAllByText(/M-0007/).length).toBeGreaterThan(0))
  })

  it('makes a study group and says what the mice are given', async () => {
    const user = userEvent.setup()
    const storage = await mac()
    await studied(storage)
    let current = element()
    const Harness = () => {
      const [m, setM] = useState(current)
      current = m
      return <MiceEditor m={m} onChange={setM} />
    }
    render(
      <StorageProvider storage={storage}>
        <MemoryRouter>
          <Harness />
        </MemoryRouter>
      </StorageProvider>,
    )
    await screen.findByLabelText('Study groups')
    await user.type(screen.getByLabelText('Study groups'), 'Treated')
    await user.click(screen.getByRole('button', { name: 'Add group' }))
    expect(current.groups.map((g) => g.name)).toEqual(['Treated'])
    await user.type(screen.getByLabelText('Infecting parasite'), 'P. berghei ANKA')
    await user.click(screen.getByLabelText('This step is the infection, so the day of the run is day 0'))
    expect(current.parasite).toBe('P. berghei ANKA')
    expect(current.infection).toBe(true)
  })
})
