import { fireEvent, render, screen } from '@testing-library/react'
import type { Module } from '../../src/domain/modules'
import { protocolTimeline } from '../../src/domain/schedule'
import { TimelineView, type TimelineEdit } from '../../src/plan/Timeline'

// The day-view timeline: blocks for hands-on work, timers and incubations,
// a lunch suggestion, and keyboard moves in the builder.

const text = (id: string, minutes: number, extra: Partial<Module> = {}): Module => ({ id, type: 'text', body: '', title: id, estimateMinutes: minutes, ...extra }) as Module
const incubate = (id: string, step: string, minutes: number): Module => ({ id, type: 'incubation', incubator: 'Incubator 2', temperature: '37 °C', seconds: minutes * 60, timer: false, step }) as unknown as Module

describe('timeline view', () => {
  const modules = [text('Seed cells', 90), incubate('i', 'Seed cells', 90), text('Stain', 60)]
  const t = protocolTimeline({ name: 'P', modules }, 0)

  it('draws every block and suggests lunch during the incubation', () => {
    render(<TimelineView timeline={t} />)
    expect(screen.getByText('Seed cells')).toBeInTheDocument()
    expect(screen.getByText(/37 °C · Incubator 2/)).toBeInTheDocument()
    expect(screen.getByText('Lunch', { selector: '.tl-title' })).toBeInTheDocument()
    expect(screen.getByText(/2 h 30 min/)).toBeInTheDocument() // hands-on: 90 + 60
  })

  it('notes when there is no room for lunch', () => {
    render(<TimelineView timeline={protocolTimeline({ name: 'P', modules: [text('Long', 6 * 60)] }, 0)} />)
    expect(screen.getByRole('note')).toHaveTextContent('No 30 min gap for lunch')
  })

  it('moves and resizes steps from the keyboard in the builder', () => {
    const edit: TimelineEdit = { onMove: vi.fn(), onResize: vi.fn(), onOpen: vi.fn() }
    render(<TimelineView timeline={t} edit={edit} />)
    const stain = screen.getByRole('button', { name: /Step 2: Stain/ })
    fireEvent.keyDown(stain, { key: 'ArrowUp' })
    expect(edit.onMove).toHaveBeenCalledWith(expect.objectContaining({ label: 'Stain' }), -5)
    fireEvent.keyDown(stain, { key: 'ArrowDown', shiftKey: true })
    expect(edit.onResize).toHaveBeenCalledWith(expect.objectContaining({ label: 'Stain' }), 65)
    fireEvent.keyDown(stain, { key: 'Enter' })
    expect(edit.onOpen).toHaveBeenCalled()
  })
})

describe('timeline box', () => {
  it('opens and closes from the whole header, and marks work outside working hours', async () => {
    const { ProtocolTimeline } = await import('../../src/plan/Timeline')
    render(<ProtocolTimeline name="P" modules={[text('Long day', 10 * 60)]} />)
    expect(screen.getByText(/Outside your working hours/)).toHaveTextContent('runs to 20:00')
    fireEvent.click(screen.getByRole('button', { name: /Timeline/ }))
    expect(screen.queryByText(/Outside your working hours/)).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: /Timeline/ }))
    expect(screen.getByText(/Outside your working hours/)).toBeInTheDocument()
  })
})
