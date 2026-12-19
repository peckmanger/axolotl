import { act, render, screen } from '@testing-library/react'
import { newPlasmid } from '../../src/domain/plasmids'
import { PlasmidMap, placeLabels } from '../../src/plasmids/PlasmidMap'

// V2.1.0: names round the ring sit at different distances so they do not
// collide, always horizontal, with the leader line reaching the text; and a
// zoomed-in map has a scrollbar along the plasmid.

describe('labels round the ring', () => {
  it('ten names crowded at one spot do not overlap', () => {
    const cx = 500
    const point = (r: number, base: number) => {
      const a = (base / 1000) * 2 * Math.PI
      return { x: cx + r * Math.sin(a), y: 270 - r * Math.cos(a) }
    }
    const items = Array.from({ length: 10 }, (_, i) => ({ key: `k${i}`, name: `Feature number ${i}`, base: 120 + i * 3, from: 160, first: 180, cut: false }))
    const out = placeLabels(items, point, cx, 540)
    const boxes = out.map((l) => ({ x0: l.anchor === 'start' ? l.text.x : l.text.x - 110, y0: l.text.y - 7, y1: l.text.y + 7 }))
    for (let i = 0; i < boxes.length; i++)
      for (let j = i + 1; j < boxes.length; j++) expect(boxes[i].y1 <= boxes[j].y0 || boxes[j].y1 <= boxes[i].y0 || Math.abs(boxes[i].x0 - boxes[j].x0) > 110).toBe(true)
    // Some sit further out than the first distance.
    expect(new Set(out.map((l) => Math.round(Math.hypot(l.hinge.x - cx, l.hinge.y - 270)))).size).toBeGreaterThan(1)
  })
})

describe('the scrollbar', () => {
  it('appears once the map is zoomed in, and not before', () => {
    const p = newPlasmid('pTest')
    p.sequence = 'ACGT'.repeat(1000)
    p.length = 4000
    p.circular = false
    const { container } = render(<PlasmidMap plasmid={p} features={[]} />)
    expect(screen.queryByRole('scrollbar')).toBeNull()
    act(() => screen.getByRole('button', { name: 'Zoom in' }).click())
    expect(screen.getByRole('scrollbar', { name: /Position along pTest/ })).toBeInTheDocument()
    expect(container.querySelector('svg.pmap')).not.toBeNull()
  })
})
