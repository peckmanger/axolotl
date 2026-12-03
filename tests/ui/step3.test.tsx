import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { CalcListPage, CalcPage } from '../../src/calc/CalcPage'
import { answerCalc, calcTarget, calcUrl } from '../../src/calc/link'
import { newModule, type CalculatorModule } from '../../src/domain/modules'
import { ModuleEditor } from '../../src/protocols/ModuleEditor'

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

  it('the builder shows the result and keeps the inputs', async () => {
    const m = { ...(newModule('calculator', 'mod-2') as CalculatorModule), calc: 'agarose' as const }
    let latest: CalculatorModule = m
    const { rerender } = render(
      <MemoryRouter>
        <ModuleEditor m={m} onChange={(x) => (latest = x as CalculatorModule)} />
      </MemoryRouter>,
    )
    expect(screen.getByText(/no numbers worked out yet/)).toBeInTheDocument()

    answerCalc(calcTarget('mod-2'), {
      calc: 'agarose',
      inputs: { percent: '2', volume: '50' },
      summary: '1 g agarose in 50 ml 1× TAE',
      rows: [{ label: 'Agarose', value: '1 g' }],
      savedAt: '2026-11-29T18:00:00Z',
    })
    await waitFor(() => expect(latest.result?.summary).toBe('1 g agarose in 50 ml 1× TAE'))
    expect(latest.inputs).toEqual({ percent: '2', volume: '50' })

    rerender(
      <MemoryRouter>
        <ModuleEditor m={latest} onChange={() => undefined} />
      </MemoryRouter>,
    )
    expect(screen.getByText('1 g agarose in 50 ml 1× TAE')).toBeInTheDocument()
    expect(screen.getByText('1 g')).toBeInTheDocument()
  })
})
