import { overviewHits, search, searchItems, type SearchSources } from '../../src/domain/search'
import { toExperiment, toProject } from '../../src/domain/projects'
import { toNote } from '../../src/domain/notes'
import { toReagent } from '../../src/domain/reagents'
import { actionFor } from '../../src/shell/shortcuts'

const empty: SearchSources = { projects: [], experiments: [], templates: [], reagents: [], recipes: [], plasmids: [], primers: [], notes: [], cultures: [], events: [], tasks: [], papers: [] }

const sources: SearchSources = {
  ...empty,
  projects: [toProject({ id: 'p1', code: '0001', name: 'Knock-outs', status: 'active', colour: '#000', notes: 'PfCRT lines' })],
  experiments: [
    toExperiment({ id: 'x1', project_id: 'p1', code: '0001-0000-0001', name: 'Sorbitol sync', status: 'planned', planned_date: '2026-12-01', settings: {}, results: '' }),
    toExperiment({ id: 'x2', project_id: 'p1', code: '0001-0000-0002', name: 'Transfection', status: 'done', planned_date: '2026-12-10', settings: {}, results: 'Sorbitol at 5 % for **10 min** before the transfection' }),
  ],
  notes: [toNote({ id: 'n1', title: 'Gel tips', body: '<p>Run at 5 V/cm</p>', tags: ['gels'], pinned: false })],
  reagents: [toReagent({ id: 'r1', name: 'D-Sorbitol', category: 'chemical', catalogue_no: 'S1876' })],
}

describe('search', () => {
  const items = searchItems(sources)
  it('finds every kind, title first, with the words in any order', () => {
    const hits = search(items, 'sorbitol')
    expect(hits.map((h) => h.item.id)).toEqual(['x1', 'r1', 'x2'])
    expect(hits[2].snippet).toMatch(/Sorbitol at 5 % for 10 min/)
    expect(search(items, 'sync sorbitol').map((h) => h.item.id)).toEqual(['x1'])
  })

  it('searches codes, tags and catalogue numbers, and strips markup from text', () => {
    expect(search(items, '#gels')[0].item.id).toBe('n1')
    expect(search(items, 's1876')[0].item.id).toBe('r1')
    expect(search(items, '1-0-2')[0].item.id).toBe('x2')
    expect(search(items, 'p>')).toEqual([])
  })

  it('filters by kind and sorts by date or name', () => {
    expect(search(items, 'sorbitol', { kinds: ['reagent'] }).map((h) => h.item.id)).toEqual(['r1'])
    expect(search(items, 'sorbitol', { sort: 'newest' }).map((h) => h.item.id)).toEqual(['x2', 'x1', 'r1'])
    expect(search(items, 'sorbitol', { sort: 'az' }).map((h) => h.item.title)).toEqual(['D-Sorbitol', 'Sorbitol sync', 'Transfection'])
  })

  it('offers the overview for today, tomorrow, last week and next week', () => {
    expect(overviewHits('last week').map((h) => h.item.path)).toEqual(['/?view=lastweek'])
    expect(overviewHits('tomor').map((h) => h.item.path)).toEqual(['/?view=tomorrow'])
    expect(overviewHits('next week')[0].item.title).toBe('Next week overview')
    expect(overviewHits('to')).toEqual([])
    // Ahead of the records, whatever the sort.
    expect(search(searchItems({ ...sources, notes: [toNote({ id: 'n2', title: 'Today', body: '', tags: [] })] }), 'today', { sort: 'az' })[0].item.kind).toBe('overview')
  })
})

describe('keyboard shortcuts', () => {
  const k = (code: string, mods: Partial<{ altKey: boolean; metaKey: boolean; ctrlKey: boolean; shiftKey: boolean }> = {}) => actionFor({ altKey: true, metaKey: false, ctrlKey: false, shiftKey: false, code, ...mods })
  it('reads Option + a physical key', () => {
    expect(k('Space')).toEqual({ do: 'search' })
    expect(k('KeyT')).toEqual({ do: 'new' })
    expect(k('KeyW')).toEqual({ do: 'close' })
    expect(k('BracketRight')).toEqual({ do: 'step', by: 1 })
    expect(k('Digit3')).toEqual({ do: 'go', to: 2 })
    expect(k('Space', { altKey: false })).toBeNull()
    expect(k('KeyT', { metaKey: true })).toBeNull()
    expect(k('KeyQ')).toBeNull()
  })
})
