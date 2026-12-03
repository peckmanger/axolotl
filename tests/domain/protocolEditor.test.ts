import { describe, expect, it, beforeEach } from 'vitest'
import { counterNumbers, hashQuery, insertAtHash, matchCommands, nextNumber, parseTime, saveCustomCommands, allCommands, splitTokens, timeTokens, tokenLabel, tokensToText } from '../../src/domain/hashCommands'
import { docToMd, mdToDoc } from '../../src/notes/markdownDoc'
import { bandLabel, bandPosition, BUILTIN_LADDERS, parseBands, parseSize } from '../../src/domain/ladders'
import { gelBlockText, loadLane, moveLane, newGel, parseGelBlock, setLaneCount } from '../../src/domain/gels'
import { newModule, moduleSummary, formatDuration, type Module } from '../../src/domain/modules'
import { pauseAfter, flowSteps } from '../../src/domain/runFlow'
import { protocolDoc, writtenBlocks } from '../../src/export/document'
import { plainText } from '../../src/notes/RichText'

beforeEach(() => localStorage.clear())

describe('# commands', () => {
  it('finds the # being typed, but not one inside a word', () => {
    expect(hashQuery('Add to #Tu', 10)).toEqual({ query: 'Tu', start: 7 })
    expect(hashQuery('#', 1)).toEqual({ query: '', start: 0 })
    expect(hashQuery('C#', 2)).toBeNull()
    expect(insertAtHash('Add to #Tu now', 7, 10, '{{Tube 1}}')).toEqual({ text: 'Add to {{Tube 1}} now', caret: 17 })
  })

  it('numbers counters through the protocol and lists the ones used', () => {
    const texts = ['Mix {{Tube 1}} and {{Tube 3}}', '- {{Fragment 1}} into {{Tube 2}}', 'again {{Tube 3}}']
    expect(nextNumber(texts, 'Tube')).toBe(4)
    expect(nextNumber(texts, 'Fragment')).toBe(2)
    expect(nextNumber(texts, 'Sample')).toBe(1)
    expect(counterNumbers(texts, 'tube')).toEqual(['1', '2', '3'])
  })

  it('reads tokens as words for exports, and times for the schedule', () => {
    const text = 'Start {{Time +1d 09:00}}, spin at {{Speed 500 × g}} into {{Tube 2}}'
    expect(splitTokens(text).filter((s) => typeof s !== 'string')).toHaveLength(3)
    expect(tokensToText(text)).toBe('Start 09:00 next day, spin at 500 × g into Tube 2')
    expect(timeTokens(text)).toEqual([{ dayOffset: 1, hhmm: '09:00' }])
    expect(parseTime('25:00')).toBeNull()
    expect(tokenLabel({ name: 'Time', value: '14:30' })).toBe('14:30')
  })

  it('takes your own commands, and ranks names that start with the query first', () => {
    saveCustomCommands([{ name: 'Column', kind: 'counter', description: 'Spin column' }])
    expect(allCommands().some((c) => c.name === 'Column' && !c.builtin)).toBe(true)
    expect(matchCommands('t')[0].name).toBe('Time')
    expect(matchCommands('col')[0].name).toBe('Column')
  })
})

describe('rich text keeps the same Markdown', () => {
  const md = [
    '## Result',
    'Bands at **1.2 kb** and *faint* ==smear==, see [plan](/experiments/x1).\nSecond line.',
    '- one\n- two',
    '1. first\n2. second',
    '- [x] imaged\n- [ ] quantify',
    '> [!warning] Ladder ran off\n> rerun at 90 V',
    '| Lane | Sample |\n| --- | --- |\n| 1 | WT |',
    '---',
    '```gel\n' + gelBlockText(newGel('agarose', 3)) + '\n```',
  ].join('\n\n')

  it('goes through the editor and comes back unchanged', () => {
    expect(docToMd(mdToDoc(md))).toBe(md)
  })

  it('turns the editor document into stored Markdown', () => {
    const doc = mdToDoc('# Title')
    expect(doc.content?.[0]).toMatchObject({ type: 'heading', attrs: { level: 1 } })
    expect(docToMd({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'bold ', marks: [{ type: 'bold' }] }, { type: 'text', text: 'end' }] }] })).toBe('**bold** end')
    expect(docToMd(mdToDoc(''))).toBe('')
  })

  it('exports a gel block as its lanes', () => {
    const g = loadLane(newGel('western', 2), newGel('western', 2).lanes[0].id, 'x')
    const text = '```gel\n' + gelBlockText({ ...g, lanes: [g.lanes[0], { ...g.lanes[1], sample: 'WT lysate', amount: '20 µg' }] }) + '\n```'
    const blocks = writtenBlocks(text)
    expect(blocks[1]).toMatchObject({ kind: 'table', columns: ['Lane', 'Loaded', 'Amount', 'Expected', 'Note'] })
    expect(plainText(text)).toContain('WT lysate\t20 µg')
    expect(plainText(text)).toContain('WESTERN BLOT')
  })
})

describe('gels and ladders', () => {
  it('has DNA and protein ladders, largest band first', () => {
    for (const l of BUILTIN_LADDERS) expect(l.bands).toEqual([...l.bands].sort((a, b) => b - a))
    expect(BUILTIN_LADDERS.some((l) => l.kind === 'protein')).toBe(true)
    expect(bandLabel(1500, 'dna')).toBe('1.5 kb')
    expect(bandLabel(70, 'protein')).toBe('70 kDa')
    expect(parseBands('10k, 5000 1.5kb 500')).toEqual([10000, 5000, 1500, 500])
    expect(parseSize('1.2 kb', 'dna')).toBe(1200)
    expect(parseSize('55 kDa', 'protein')).toBe(55)
  })

  it('places bigger bands higher up the gel', () => {
    const l = BUILTIN_LADDERS[0]
    expect(bandPosition(10000, l)).toBeCloseTo(0.08)
    expect(bandPosition(500, l)).toBeCloseTo(0.92)
    expect(bandPosition(5000, l)).toBeLessThan(bandPosition(1000, l))
  })

  it('loads, moves and counts lanes', () => {
    let g = newGel('agarose', 4)
    expect(g.lanes[0].ladder).toBe(true)
    g = loadLane(g, g.lanes[2].id, 'PCR 1')
    g = moveLane(g, 2, 1)
    expect(g.lanes[1].sample).toBe('PCR 1')
    expect(setLaneCount(g, 6).lanes).toHaveLength(6)
    expect(setLaneCount(g, 2).lanes[1].sample).toBe('PCR 1')
    expect(parseGelBlock('not json').lanes).toEqual([])
  })
})

describe('incubation, imaging and the end of a day', () => {
  const day = (n: number): Module => ({ ...newModule('day'), label: `Day ${n}`, day: n }) as Module
  const text = (body: string): Module => ({ ...newModule('text'), body }) as Module
  const incubate = (seconds: number): Module => ({ ...newModule('incubation'), incubator: 'Shaker', temperature: '37 °C', seconds }) as Module

  it('summarises and exports the new elements', () => {
    const inc = incubate(16 * 3600)
    expect(moduleSummary(inc)).toBe('Shaker · 37 °C · 16 h')
    expect(formatDuration(86400 + 3600)).toBe('1 d 1 h')
    expect(moduleSummary({ ...newModule('imaging'), microscope: 'Confocal' } as Module)).toBe('Image on Confocal')
    const doc = protocolDoc({ id: 'v', template_id: 't', version_no: 1, name: 'P', folder: '', tags: [], modules: [inc, { ...newModule('gel') } as Module], schema_version: 1, locked: true })
    expect(doc.blocks.some((b) => b.kind === 'para' && b.text.startsWith('Incubate · Shaker'))).toBe(true)
    expect(doc.blocks.some((b) => b.kind === 'table' && b.columns[0] === 'Lane')).toBe(true)
  })

  it('knows when a day ends and when the next starts', () => {
    const mods = [day(1), text('a'), text('b'), day(2), text('Start {{Time 08:30}}'), day(4), text('c')]
    expect(flowSteps(mods).map((s) => s.dayNo)).toEqual([1, 1, 2, 4])
    const now = new Date(2026, 11, 3, 15, 0)
    expect(pauseAfter(mods, 0, now)).toBeNull()
    const p = pauseAfter(mods, 1, now)
    expect(p).toMatchObject({ kind: 'day-end', dayLabel: 'Day 1', nextLabel: 'Day 2', reason: 'time' })
    if (p?.kind === 'day-end') expect([p.at.getDate(), p.at.getHours(), p.at.getMinutes()]).toEqual([4, 8, 30])
    const q = pauseAfter(mods, 2, now)
    if (q?.kind === 'day-end') expect([q.at.getDate(), q.at.getHours(), q.reason]).toEqual([5, 10, 'default'])
    expect(pauseAfter(mods, 3, now)).toEqual({ kind: 'protocol-end' })
  })

  it('takes a "+1d" time written the day before', () => {
    const mods = [day(1), text('Start Day 2 at {{Time +1d 09:15}}'), day(2), text('go')]
    const p = pauseAfter(mods, 0, new Date(2026, 11, 3, 15, 0))
    expect(p).toMatchObject({ reason: 'time' })
    if (p?.kind === 'day-end') expect([p.at.getDate(), p.at.getHours(), p.at.getMinutes()]).toEqual([4, 9, 15])
  })

  it('lets an overnight incubation push the next start later', () => {
    const mods = [day(1), { ...incubate(24 * 3600), step: undefined }, day(2), text('go')]
    const p = pauseAfter(mods, 0, new Date(2026, 11, 3, 15, 2))
    expect(p).toMatchObject({ kind: 'day-end', reason: 'incubation', waitSeconds: 86400 })
    if (p?.kind === 'day-end') expect([p.at.getDate(), p.at.getHours(), p.at.getMinutes()]).toEqual([4, 15, 5])
  })
})
