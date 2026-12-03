import { filterRuns, type BookFilter } from '../../src/book/LabBookPage'
import { calcDef } from '../../src/calc'
import { defaults } from '../../src/calc/types'
import { newProtocol } from '../../src/domain/protocols'
import { newEntry, newRun, replay, closeRun } from '../../src/domain/runs'
import { menuItems, contextOf } from '../../src/shell/ContextMenu'
import { deletableOf } from '../../src/shell/deleteFromMenu'
import type { RunView } from '../../src/runs/useRuns'

// Tabs, right-click and phone polish: the parts that are plain functions.

const view = (name: string, startedAt: string, experiment: string | null, opts: { deviation?: string; finish?: boolean } = {}): RunView => {
  const v = { ...newProtocol(name, null), locked: true }
  let run = newRun(v, experiment, { now: new Date(startedAt), device: 'Mac' })
  if (opts.finish) run = closeRun(run, 'finished', new Date(startedAt))
  const entries = opts.deviation ? [newEntry(run, 'deviation', null, { text: opts.deviation })] : []
  return { run, entries, state: replay(entries) }
}

describe('the lab book', () => {
  const runs = [
    view('Gibson assembly', '2026-10-03T09:00:00Z', 'x1', { deviation: 'Spun 6 min', finish: true }),
    view('Agarose gel', '2026-11-28T09:00:00Z', 'x2'),
    view('Miniprep', '2026-12-01T09:00:00Z', null, { finish: true }),
  ]
  const lookup = {
    experiment: (id: string | null) => ({ x1: { code: '0001-0000-0001', name: 'Knock-out', project_id: 'p1' }, x2: { code: '0002-0000-0001', name: 'Screen', project_id: 'p2' } })[id ?? ''] as never,
    projectName: (id: string | null) => ({ p1: 'Kinases', p2: 'Transport' })[id ?? ''] ?? '',
  }
  const base: BookFilter = { q: '', status: 'all', project: 'all', when: 'all', deviationsOnly: false, sort: 'newest' }
  const names = (f: Partial<BookFilter>, now = Date.parse('2026-12-02T12:00:00Z')) => filterRuns(runs, { ...base, ...f }, lookup, now).map((r) => r.run.protocol_snapshot.name)

  it('sorts newest first by default, and by name or oldest on request', () => {
    expect(names({})).toEqual(['Miniprep', 'Agarose gel', 'Gibson assembly'])
    expect(names({ sort: 'oldest' })).toEqual(['Gibson assembly', 'Agarose gel', 'Miniprep'])
    expect(names({ sort: 'name' })).toEqual(['Agarose gel', 'Gibson assembly', 'Miniprep'])
    expect(names({ sort: 'deviations' })[0]).toBe('Gibson assembly')
  })

  it('searches the protocol, the experiment, the project and what was noted', () => {
    expect(names({ q: 'knock' })).toEqual(['Gibson assembly'])
    expect(names({ q: 'transport' })).toEqual(['Agarose gel'])
    expect(names({ q: 'spun 6' })).toEqual(['Gibson assembly'])
    expect(names({ q: '1-0-1' })).toEqual(['Gibson assembly'])
  })

  it('filters by status, project, time and deviations', () => {
    expect(names({ status: 'running' })).toEqual(['Agarose gel'])
    expect(names({ project: 'p1' })).toEqual(['Gibson assembly'])
    expect(names({ when: '7' })).toEqual(['Miniprep', 'Agarose gel'])
    expect(names({ deviationsOnly: true })).toEqual(['Gibson assembly'])
  })
})

describe('delete from the right-click menu', () => {
  it('knows what an address can be deleted as', () => {
    expect(deletableOf('/notes/n1')).toEqual({ kind: 'note', id: 'n1' })
    expect(deletableOf('/experiments/x1?tab=results')).toEqual({ kind: 'experiment', id: 'x1' })
    expect(deletableOf('/experiments/new')).toBeNull()
    expect(deletableOf('/runs/r1')).toBeNull() // the lab book is never deleted
    expect(deletableOf('/notes')).toBeNull()
  })

  it('puts Delete last, after a separator, on a link and on the page', () => {
    const noop = () => undefined
    const act = {
      open: noop, openTab: noop, copy: noop, urlOf: (p: string) => p, back: noop, forward: noop, reload: noop,
      closeTab: noop, closeOthers: noop, duplicateTab: noop, tabCount: 1, hereTitle: 'Today', pinned: () => false, togglePin: noop,
      remove: (path: string) => (deletableOf(path) ? { label: 'Delete note', danger: true, run: noop } : null),
    }
    document.body.innerHTML = '<a id="a" href="/notes/n1">Buffer recipe</a><p id="p">x</p>'
    const link = menuItems(contextOf(document.getElementById('a')!, window.location.origin, '/', ''), '/', act)
    const labels = link.items.map((i) => (i === 'sep' ? '—' : i.label))
    expect(labels).toEqual(['Open', 'Open in new tab', 'Pin note to the sidebar', '—', 'Copy link', '—', 'Delete note'])
    expect(link.items.at(-1)).toMatchObject({ danger: true })
    const page = menuItems(contextOf(document.getElementById('p')!, window.location.origin, '/', ''), '/notes/n1', act)
    expect(page.items.at(-1)).toMatchObject({ label: 'Delete note' })
    const elsewhere = menuItems(contextOf(document.getElementById('p')!, window.location.origin, '/', ''), '/plan', act)
    expect(elsewhere.items.map((i) => (i === 'sep' ? '—' : i.label))).not.toContain('Delete note')
  })
})

describe('the PCR cycler programme', () => {
  it('runs the cycle count down the three steps it repeats', () => {
    const def = calcDef('pcr')!
    const r = def.compute({ ...defaults(def), amplicon: '3000' })
    const t = r.tables!.find((t) => t.title === 'Cycler programme')!
    expect(t.spans).toEqual([{ row: 1, col: 1, rows: 3 }])
    expect(t.rows.slice(1, 4).map((r) => r[0])).toEqual(['Denaturation', 'Primer annealing', 'Elongation'])
    expect(t.rows[1][1]).toMatch(/×$/)
  })
})
