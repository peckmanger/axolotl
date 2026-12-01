import { newModule, type CalcSaved } from '../../src/domain/modules'
import { removeExperimentCalc, setExperimentCalc, toExperiment, type Experiment } from '../../src/domain/projects'
import { archiveTemplate, duplicateProtocol, groupTemplates, inLibrary, newProtocol, planDelete, toVersion, versionRow } from '../../src/domain/protocols'
import { experimentCalcEntries, extraCalcs, newRun, replay, stepsOf, snapshotOf } from '../../src/domain/runs'
import { experimentDoc, runDoc } from '../../src/export/document'
import { toMarkdown } from '../../src/export/render'
import { pinOfPath } from '../../src/shell/pins'
import { appPath, contextOf, menuItems, wantsNativeMenu } from '../../src/shell/ContextMenu'

const result = (summary: string): CalcSaved => ({ calc: 'agarose', inputs: { percent: 2 }, summary, rows: [{ label: 'Agarose', value: '1 g' }], savedAt: '2026-12-01T10:00:00Z' })

const experiment = (settings: Record<string, unknown> = {}): Experiment =>
  toExperiment({ id: 'x1', project_id: 'p1', code: '0001-0000-0001', name: 'Gel', status: 'planned', settings })

describe('calculations changed for one experiment', () => {
  it('are read back from the stored settings, and junk is dropped', () => {
    const x = experiment({
      calcs: [
        { id: 'm1', moduleId: 'm1', calc: 'agarose', title: 'Gel', result: result('2 % gel'), why: '12 lanes' },
        { id: 'bad', calc: 'not-a-calculator' },
        { id: 'e1', moduleId: null, calc: 'dilution', title: '', result: { nonsense: true } },
      ],
    })
    expect(x.settings.calcs).toHaveLength(2)
    expect(x.settings.calcs![0]).toMatchObject({ moduleId: 'm1', why: '12 lanes', result: { summary: '2 % gel' } })
    // A missing title falls back to the calculator's name; a broken result to none.
    expect(x.settings.calcs![1]).toMatchObject({ moduleId: null, title: 'Dilution (C1V1 = C2V2)', result: null })
  })

  it('are added, replaced and removed by id', () => {
    let s = setExperimentCalc({ replicates: 2 }, { id: 'a', moduleId: null, calc: 'pcr', title: 'PCR', result: null })
    s = setExperimentCalc(s, { id: 'a', moduleId: null, calc: 'pcr', title: 'PCR 2', result: null })
    expect(s.calcs).toEqual([{ id: 'a', moduleId: null, calc: 'pcr', title: 'PCR 2', result: null }])
    s = removeExperimentCalc(s, 'a')
    expect(s).toEqual({ replicates: 2 })
  })

  it('go into a new run as values and deviations; the protocol copy is untouched', () => {
    const calc = { ...newModule('calculator'), calc: 'agarose' as const, result: result('1 % gel') }
    const v = { ...newProtocol('Gel', null), locked: true, modules: [newModule('text'), calc] }
    const run = newRun(v, 'x1')
    const entries = experimentCalcEntries(run, [
      { id: calc.id, moduleId: calc.id, calc: 'agarose', title: 'Gel', result: result('2 % gel'), why: '12 lanes' },
      { id: 'e1', moduleId: null, calc: 'dilution', title: 'Stock', result: result('Dilute 1:10') },
      { id: 'e2', moduleId: null, calc: 'pcr', title: 'Not worked out', result: null },
    ])
    expect(entries.map((e) => e.kind)).toEqual(['value', 'deviation', 'value', 'deviation'])
    const state = replay(entries)
    expect(state.calcs[calc.id]).toMatchObject({ summary: '2 % gel', from: 'experiment' })
    const step = stepsOf(snapshotOf(run)).find((s) => s.modules.some((m) => m.id === calc.id))!
    expect(state.notes.find((n) => n.step_id === step.key)?.body.text).toBe('Gel adjusted for this experiment: 2 % gel (12 lanes)')
    expect(state.notes.find((n) => n.step_id === null)?.body.text).toBe('Stock added for this experiment: Dilute 1:10')
    expect(extraCalcs(state).map((c) => c.title)).toEqual(['Stock'])
    expect((snapshotOf(run).modules[1] as typeof calc).result?.summary).toBe('1 % gel')

    const md = toMarkdown(runDoc(run, entries))
    expect(md).toContain('Deviations (2)')
    expect(md).toContain('2 % gel')
    expect(md).toContain('Calculations added for this experiment')
  })

  it('are in the experiment export, marked as differing from the protocol', () => {
    const calc = { ...newModule('calculator'), calc: 'agarose' as const, result: result('1 % gel') }
    const v = { ...newProtocol('Gel', null), modules: [calc] }
    const x = experiment({ calcs: [{ id: calc.id, moduleId: calc.id, calc: 'agarose', title: 'Gel', result: result('2 % gel'), why: '12 lanes' }] })
    const md = toMarkdown(experimentDoc({ experiment: x, project: undefined, protocol: v }))
    expect(md).toContain('Calculations changed for this experiment')
    expect(md).toContain('Gel (adjusted)')
    expect(md).toContain('Why: 12 lanes')
  })
})

describe('the protocol archive', () => {
  const v1 = { ...newProtocol('Miniprep', null), locked: true }
  const v2 = { ...v1, id: 'v2', version_no: 2, locked: false }

  it('archives every version, and leaves the library', () => {
    const [t] = groupTemplates([v1, v2])
    expect(t.archived).toBe(false)
    const archived = groupTemplates(archiveTemplate(t, '2026-12-01T10:00:00Z'))
    expect(archived[0].archived).toBe(true)
    expect(inLibrary(archived)).toEqual([])
    expect(groupTemplates(archiveTemplate(archived[0], null))[0].archived).toBe(false)
  })

  it('never sends archived_at for a row that never had it (before the migration)', () => {
    expect('archived_at' in versionRow(toVersion(versionRow(v1)))).toBe(false)
    expect(versionRow({ ...v1, archived_at: null })).toMatchObject({ archived_at: null })
    expect(duplicateProtocol({ ...v1, archived_at: '2026-12-01' }).archived_at).toBeNull()
  })

  it('deletes for good what no run used, and retires what a run started from', () => {
    const [t] = groupTemplates([v1, v2])
    const plan = planDelete(t, new Set([v1.id]))
    expect(plan.purge).toEqual(['v2'])
    expect(plan.retire.map((v) => v.id)).toEqual([v1.id])
  })
})

describe('pins and the right-click menu', () => {
  it('knows what a path can be pinned as', () => {
    expect(pinOfPath('/projects/p1')).toEqual({ kind: 'project', id: 'p1' })
    expect(pinOfPath('/protocols/t1?v=2')).toEqual({ kind: 'protocol', id: 't1' })
    expect(pinOfPath('/notes/n1')).toEqual({ kind: 'note', id: 'n1' })
    expect(pinOfPath('/experiments/new?project=p1')).toBeNull()
    expect(pinOfPath('/calc/pcr')).toBeNull()
  })

  it('leaves typing fields, and shift-click, to the browser', () => {
    document.body.innerHTML = '<div id="d"><textarea id="t"></textarea><a id="a" href="/axolotl/projects/p1">1 · Knock-outs</a></div>'
    expect(wantsNativeMenu(document.getElementById('t'), false)).toBe(true)
    expect(wantsNativeMenu(document.getElementById('a'), true)).toBe(true)
    expect(wantsNativeMenu(document.getElementById('a'), false)).toBe(false)
  })

  it('reads the app path from a link, under the GitHub Pages base', () => {
    expect(appPath('https://x.github.io/axolotl/projects/p1?tab=2', 'https://x.github.io', '/axolotl/')).toBe('/projects/p1?tab=2')
    expect(appPath('https://example.org/paper', 'https://x.github.io', '/axolotl/')).toBeNull()
    expect(appPath('http://localhost:5173/notes/n1', 'http://localhost:5173', '/')).toBe('/notes/n1')
  })

  const act = () => {
    const did: string[] = []
    return {
      did,
      act: {
        open: (p: string) => did.push(`open ${p}`),
        openTab: (p: string, t: string) => did.push(`tab ${p} ${t}`),
        copy: (t: string) => did.push(`copy ${t}`),
        urlOf: (p: string) => `https://x.github.io/axolotl${p}`,
        back: () => did.push('back'),
        forward: () => did.push('forward'),
        reload: () => did.push('reload'),
        closeTab: (id: string) => did.push(`close ${id}`),
        closeOthers: (id: string) => did.push(`others ${id}`),
        duplicateTab: (id: string) => did.push(`dup ${id}`),
        tabCount: 2,
        hereTitle: 'Today',
        pinned: () => false,
        togglePin: (p: { kind: string; id: string }) => did.push(`pin ${p.kind} ${p.id}`),
      },
    }
  }

  it('offers a link: open, open in a new app tab, pin, copy', () => {
    document.body.innerHTML = '<a id="a" href="/axolotl/projects/p1"><b id="b">1</b> Knock-outs</a>'
    const ctx = contextOf(document.getElementById('b')!, window.location.origin, '/axolotl/', '')
    const { did, act: a } = act()
    const menu = menuItems(ctx, '/', a)
    expect(menu.title).toBe('1 Knock-outs')
    const labels = menu.items.map((i) => (i === 'sep' ? '—' : i.label))
    expect(labels).toEqual(['Open', 'Open in new tab', 'Pin project to the sidebar', '—', 'Copy link'])
    for (const i of menu.items) if (i !== 'sep') i.run()
    expect(did).toEqual(['open /projects/p1', 'tab /projects/p1 1 Knock-outs', 'pin project p1', 'copy https://x.github.io/axolotl/projects/p1'])
  })

  it('offers a tab its own actions, and the page elsewhere', () => {
    document.body.innerHTML = '<div data-tab-id="t2"><button id="b">Notes</button></div><p id="p">Text</p>'
    const { act: a } = act()
    const tab = menuItems(contextOf(document.getElementById('b')!, window.location.origin, '/', ''), '/', a)
    expect(tab.items.map((i) => (i === 'sep' ? '—' : i.label))).toEqual(['Duplicate tab', 'Close other tabs', 'Close tab'])
    const page = menuItems(contextOf(document.getElementById('p')!, window.location.origin, '/', 'some words'), '/experiments/x1', a)
    const labels = page.items.map((i) => (i === 'sep' ? '—' : i.label))
    expect(labels[0]).toBe('Copy')
    expect(labels).toContain('Pin this experiment to the sidebar')
    expect(labels).toContain('Open this page in a new tab')
  })
})
