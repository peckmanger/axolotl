import { act, render, screen } from '@testing-library/react'
import { newPlasmid } from '../../src/domain/plasmids'
import { PlasmidMap } from '../../src/plasmids/PlasmidMap'

// V2.0.1: zooming into a circular plasmid and then turning it took the page
// down. A drag's new position was worked out inside a state updater that
// read the drag as React ran it; when the pointer had been let go first, the
// drag was gone and the updater threw. Both events land in one batch here,
// which is the order a slow, zoomed-in render produces.

const box = { left: 0, top: 0, width: 1000, height: 440, right: 1000, bottom: 440, x: 0, y: 0, toJSON: () => ({}) }

function plasmid() {
  const p = newPlasmid('pTest')
  p.sequence = 'ACGT'.repeat(1000)
  p.length = 4000
  p.circular = true
  return p
}

describe('plasmid map', () => {
  it('turning a zoomed-in circular map and letting go at once does not crash', () => {
    const select = vi.fn()
    const { container } = render(<PlasmidMap plasmid={plasmid()} features={[]} onSelect={select} />)
    const svg = container.querySelector('svg.pmap') as SVGSVGElement
    svg.getBoundingClientRect = () => box as DOMRect
    act(() => {
      for (let i = 0; i < 12; i++) svg.dispatchEvent(new WheelEvent('wheel', { deltaY: -200, clientX: 500, clientY: 40, bubbles: true, cancelable: true }))
    })
    const grab = container.querySelector('.pmap-grab') as SVGGElement
    act(() => {
      grab.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, button: 0, clientX: 500 }))
      window.dispatchEvent(new MouseEvent('pointermove', { clientX: 600 }))
      window.dispatchEvent(new MouseEvent('pointerup', { clientX: 600 }))
    })
    expect(container.querySelector('svg.pmap')).not.toBeNull()
    expect(screen.queryByRole('alert')).toBeNull()
  })
})
