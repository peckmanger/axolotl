import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { CalcListPage, CalcPage } from '../../src/calc/CalcPage'
import { answerCalc, calcTarget, calcUrl } from '../../src/calc/link'
import { newModule, type CalculatorModule } from '../../src/domain/modules'
import { newProtocol } from '../../src/domain/protocols'
import { Builder } from '../../src/protocols/Builder'
import { LocalCache } from '../../src/storage/cache'
import { FolderStore } from '../../src/storage/folder/folderStore'
import { Storage } from '../../src/storage/storage'
import { StorageProvider } from '../../src/storage/StorageProvider'
import { MemoryRemote } from '../../src/storage/sync/memoryRemote'
import { memoryHandleStore } from '../fakes/fakeFs'

// The calculator screens, and how a protocol step gets its numbers.

function app(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/calc" element={<CalcListPage />} />
        <Route path="/calc/:id" element={<CalcPage />} />
      </Routes>
    </MemoryRouter>,
  )
}

describe('a calculator on its own', () => {
  it('lists every calculator', async () => {
    app('/calc')
    for (const name of ['Molarity', 'Dilution', 'SDS-PAGE gel', 'PCR master mix', 'Gibson assembly', 'RCF ↔ RPM', 'Percentage solutions']) {
      expect(await screen.findByText(name)).toBeInTheDocument()
    }
  })

  it('works out the answer as you type, and in the units you pick', async () => {
    const user = userEvent.setup()
    app('/calc/dilution')
    const c1 = await screen.findByLabelText('Stock concentration (C1)')
    await user.clear(c1)
    await user.type(c1, '100')
    expect(await screen.findByText('10 µL stock + 990 µL diluent')).toBeInTheDocument()
    await user.selectOptions(screen.getByLabelText('Final volume (V2) unit'), 'ul')
    expect(await screen.findByText('10 nL stock + 990 nL diluent')).toBeInTheDocument()
    expect(screen.getByText(/hard to pipette/)).toBeInTheDocument()
  })

  it('says what is missing instead of showing a wrong number', async () => {
    const user = userEvent.setup()
    app('/calc/molarity')
    await user.clear(screen.getByLabelText('Molecular weight'))
    expect(await screen.findByText('Pick a compound or enter the molecular weight.')).toBeInTheDocument()
  })

  it('a gel percentage can be changed, and Gibson fragments added', async () => {
    const user = userEvent.setup()
    app('/calc/agarose')
    const pct = await screen.findByLabelText('Gel percentage')
    await user.clear(pct)
    await user.type(pct, '2')
    expect(await screen.findByText(/1 g agarose in 50 mL/)).toBeInTheDocument()

    app('/calc/gibson')
    expect(await screen.findByLabelText('Length (bp) of Insert 1')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Add insert' }))
    expect(await screen.findByLabelText('Length (bp) of Insert 2')).toBeInTheDocument()
  })
})

describe('opened from a protocol step', () => {
  it('hands the result back to the step that asked', async () => {
    const user = userEvent.setup()
    const target = calcTarget('mod-1')
    app(calcUrl('agarose', target, 'Pour the gel').replace(/^\/?/, '/').replace('//', '/'))

    const answers: unknown[] = []
    const ch = new BroadcastChannel('axolotl-calc')
    ch.onmessage = (e: MessageEvent<{ target: string }>) => e.data.target === target && answers.push(e.data)

    expect(await screen.findByText(/Calculator for Pour the gel/i)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Use these numbers' }))
    await waitFor(() => expect(answers).toHaveLength(1))
    ch.close()
  })

  it('the builder shows the result, keeps the inputs and saves them with the protocol', async () => {
    // V2.0.1: the answer reached the step, then the builder reset itself to
    // the protocol as it was loaded, and the numbers never got saved. Here
    // the answer is already waiting when the builder opens, as it is after
    // the calculator tab closes, and the protocol has more than three steps,
    // so the calculator's card starts closed.
    const storage = new Storage(await LocalCache.open(`ui-step3-${Math.random()}`), new FolderStore(memoryHandleStore(), { supported: false, picker: async () => { throw new Error('no folder') } }), new MemoryRemote())
    const v = newProtocol('Gel', null)
    const calc = { ...(newModule('calculator', 'mod-2') as CalculatorModule), calc: 'agarose' as const }
    v.modules = [newModule('text', 't1'), newModule('text', 't2'), newModule('text', 't3'), calc]
    const saved = vi.spyOn(storage, 'save').mockResolvedValue(undefined as never)

    answerCalc(calcTarget('mod-2'), {
      calc: 'agarose',
      inputs: { percent: '2', volume: '50' },
      summary: '1 g agarose in 50 ml 1× TAE',
      rows: [{ label: 'Agarose', value: '1 g' }],
      savedAt: '2026-11-29T18:00:00Z',
    })
    render(
      <StorageProvider storage={storage}>
        <MemoryRouter>
          <Builder version={v} folders={[]} onlyVersion />
        </MemoryRouter>
      </StorageProvider>,
    )
    expect((await screen.findAllByText('1 g agarose in 50 ml 1× TAE')).length).toBeGreaterThan(0)
    await waitFor(() => expect(saved).toHaveBeenCalled(), { timeout: 2000 })
    const row = saved.mock.calls.at(-1)![1] as unknown as { modules: CalculatorModule[] }
    const kept = row.modules.find((m) => m.id === 'mod-2')!
    expect(kept.result?.summary).toBe('1 g agarose in 50 ml 1× TAE')
    expect(kept.inputs).toEqual({ percent: '2', volume: '50' })
  })
})
