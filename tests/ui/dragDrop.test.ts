import { beforeEach, describe, expect, it } from 'vitest'
import { DRAG_MIME, pathOfHref, readDrag, writeDrag, type DragItem } from '../../src/shell/dragDrop'
import { movePin, pin, pins, unpin, isPinned, pinOfPath } from '../../src/shell/pins'

// V2.11.0. The parts worth pinning down are the two translations: a link into
// something the app understands, and a drop into a place in a list.

class FakeTransfer {
  data: Record<string, string> = {}
  effectAllowed = ''
  get types() {
    return Object.keys(this.data)
  }
  setData(k: string, v: string) {
    this.data[k] = v
  }
  getData(k: string) {
    return this.data[k] ?? ''
  }
}

const transfer = () => new FakeTransfer() as unknown as DataTransfer

describe('what a dragged link means', () => {
  it('reads a path out of a link inside the app, query and all', () => {
    expect(pathOfHref('/projects/abc')).toBe('/projects/abc')
    expect(pathOfHref('/search?q=kelch')).toBe('/search?q=kelch')
    expect(pathOfHref(`${window.location.origin}/notes/n1`)).toBe('/notes/n1')
  })

  it('ignores a link that leaves the app', () => {
    expect(pathOfHref('https://example.org/projects/abc')).toBe(null)
    expect(pathOfHref('mailto:paul@example.org')).toBe(null)
  })

  it('carries the path and the name, and a plain-text name for anything else', () => {
    const dt = transfer()
    writeDrag(dt, { path: '/projects/abc', title: '1 Artemisinin tolerance' })
    expect(dt.types).toContain(DRAG_MIME)
    expect(dt.getData('text/plain')).toBe('1 Artemisinin tolerance')
    expect(readDrag(dt)).toEqual({ path: '/projects/abc', title: '1 Artemisinin tolerance' })
  })

  it('ignores a drop that is not ours, or is nonsense', () => {
    const outside = transfer()
    outside.setData('text/plain', 'hello')
    expect(readDrag(outside)).toBe(null)
    const broken = transfer()
    broken.setData(DRAG_MIME, '{oh no')
    expect(readDrag(broken)).toBe(null)
    const wrong = transfer()
    wrong.setData(DRAG_MIME, JSON.stringify({ title: 'no path' } as unknown as DragItem))
    expect(readDrag(wrong)).toBe(null)
  })

  it('knows what a path can be pinned as', () => {
    expect(pinOfPath('/projects/abc')).toEqual({ kind: 'project', id: 'abc' })
    expect(pinOfPath('/experiments/new')).toBe(null)
    expect(pinOfPath('/calendar')).toBe(null)
  })
})

describe('dropping on the sidebar', () => {
  beforeEach(() => {
    localStorage.clear()
    for (const p of [...pins()]) unpin(p.kind, p.id)
  })

  it('pins once, however many times it is dropped', () => {
    pin('project', 'a')
    pin('project', 'a')
    expect(pins()).toEqual([{ kind: 'project', id: 'a' }])
    expect(isPinned('project', 'a')).toBe(true)
  })

  it('moves a pin to the gap it was dropped in', () => {
    pin('project', 'a')
    pin('project', 'b')
    pin('note', 'c')
    movePin('note', 'c', 0)
    expect(pins().map((p) => p.id)).toEqual(['c', 'a', 'b'])
    movePin('note', 'c', 3)
    expect(pins().map((p) => p.id)).toEqual(['a', 'b', 'c'])
    movePin('project', 'a', 2)
    expect(pins().map((p) => p.id)).toEqual(['b', 'a', 'c'])
  })

  it('does nothing for a pin that is not there', () => {
    pin('project', 'a')
    movePin('project', 'zz', 0)
    expect(pins().map((p) => p.id)).toEqual(['a'])
  })
})
