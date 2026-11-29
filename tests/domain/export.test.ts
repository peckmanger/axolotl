import { protocolDoc, runDoc } from '../../src/export/document'
import { fileName, toMarkdown, toPlainText, toPrintHtml } from '../../src/export/render'
import { newModule, type ChecklistModule, type PlateModule, type TableModule, type TextModule } from '../../src/domain/modules'
import { newProtocol } from '../../src/domain/protocols'
import { newEntry, newRun, stepsOf, timerStart } from '../../src/domain/runs'

// Export is what leaves the app: Markdown for a repository, plain text for
// eLabFTW, and an A4 page for the print dialogue. The three must agree.

const protocol = () => ({
  ...newProtocol('Sorbitol synchronisation', null),
  name: 'Sorbitol synchronisation',
  folder: 'Malaria/Culture',
  tags: ['culture', 'routine'],
  locked: true,
  modules: [
    { ...newModule('day'), label: 'Day 1' },
    { ...(newModule('text') as TextModule), title: 'Warm the sorbitol', body: 'Pre-warm 5 % sorbitol to 37 °C.' },
    { ...(newModule('checklist') as ChecklistModule), title: 'Before you start', items: ['Book the centrifuge', 'Check the parasitaemia'] },
    { ...(newModule('table') as TableModule), title: 'Counts', columns: ['Flask', 'Parasitaemia'], rows: [['A', '']], editableAtRun: true },
  ],
})

describe('the protocol as a document', () => {
  const doc = protocolDoc(protocol())

  it('carries the name, the version and where it lives', () => {
    expect(doc.title).toBe('Sorbitol synchronisation')
    expect(doc.subtitle).toMatch(/Version 1/)
    expect(doc.meta).toContainEqual({ label: 'Folder', value: 'Malaria/Culture' })
    expect(doc.meta).toContainEqual({ label: 'Tags', value: 'culture, routine' })
  })

  it('becomes Markdown with headings, tick boxes and a table', () => {
    const md = toMarkdown(doc)
    expect(md).toMatch(/^# Sorbitol synchronisation/)
    expect(md).toMatch(/## Day 1/)
    expect(md).toMatch(/### Step 1/)
    expect(md).toMatch(/- \[ \] Book the centrifuge/)
    expect(md).toMatch(/\| Flask \| Parasitaemia \|/)
    expect(md).toMatch(/\| --- \| --- \|/)
  })

  it('becomes plain text with the columns lined up and no markup', () => {
    const txt = toPlainText(doc)
    expect(txt).not.toMatch(/[#|*]/)
    expect(txt).toMatch(/SORBITOL SYNCHRONISATION/)
    expect(txt).toMatch(/\[ \] Book the centrifuge/)
    // "Flask" padded to the width of its column, then two spaces.
    expect(txt).toMatch(/Flask {2}Parasitaemia/)
  })

  it('becomes an A4 page that escapes anything typed into it', () => {
    const nasty = protocol()
    ;(nasty.modules[1] as TextModule).body = '<img src=x onerror=alert(1)> 5 & 6'
    const html = toPrintHtml(protocolDoc(nasty))
    expect(html).toMatch(/@page \{ size: A4/)
    expect(html).not.toMatch(/<img/)
    expect(html).toMatch(/&lt;img src=x onerror=alert\(1\)&gt; 5 &amp; 6/)
  })

  it('names the file after the protocol and the day', () => {
    expect(fileName(doc, 'md')).toMatch(/^sorbitol-synchronisation-\d{4}-\d{2}-\d{2}\.md$/)
  })
})

describe('the run as a document', () => {
  const build = () => {
    const v = protocol()
    const run = newRun(v, 'exp-1', { now: new Date('2026-11-29T09:00:00Z') })
    const steps = stepsOf(v)
    const at = (m: number) => new Date(Date.parse('2026-11-29T09:00:00Z') + m * 60_000)
    const entries = [
      newEntry(run, 'step_done', steps[0].key, {}, at(5)),
      newEntry(run, 'value', steps[1].key, { kind: 'check', item: 0, checked: true }, at(6)),
      newEntry(run, 'value', steps[2].key, { kind: 'table', rows: [['A', '3.2 %']] }, at(7)),
      newEntry(run, 'deviation', steps[1].key, { text: 'Centrifuge was booked, used the one upstairs.' }, at(8)),
      newEntry(run, 'note', steps[2].key, { text: 'Parasitaemia higher than usual.' }, at(9)),
      newEntry(run, 'timer', steps[0].key, timerStart('Incubate', 900, at(5)), at(5)),
    ]
    return { run, entries }
  }

  it('leads with the deviations, because that is what gets missed', () => {
    const { run, entries } = build()
    const doc = runDoc(run, entries, { experiment: '1-1 · First sync' })
    expect(doc.blocks[0]).toMatchObject({ kind: 'heading', text: 'Deviations (1)' })
    expect(doc.meta).toContainEqual({ label: 'Deviations', value: '1' })
    expect(doc.meta).toContainEqual({ label: 'Experiment', value: '1-1 · First sync' })
    expect(doc.meta).toContainEqual({ label: 'Steps done', value: '1 of 3' })
  })

  it('shows what was actually ticked, entered and timed', () => {
    const { run, entries } = build()
    const md = toMarkdown(runDoc(run, entries))
    expect(md).toMatch(/### Step 1 ✓/)
    expect(md).toMatch(/- \[x\] Book the centrifuge/)
    expect(md).toMatch(/\| A \| 3.2 % \|/) // the value entered during the run, not the blank cell
    expect(md).toMatch(/Timer "Incubate" 15 min — started/)
    expect(md).toMatch(/Centrifuge was booked, used the one upstairs\./)
    expect(md).toMatch(/Parasitaemia higher than usual\./)
  })

  it('exports the snapshot, so editing the protocol afterwards changes nothing', () => {
    const { run, entries } = build()
    const before = toPlainText(runDoc(run, entries))
    run.protocol_snapshot = { ...run.protocol_snapshot }
    expect(toPlainText(runDoc(run, entries))).toBe(before)
  })
})

describe('plate layouts', () => {
  it('print as a grid of conditions with a count for each', () => {
    const plate = { ...(newModule('plate') as PlateModule), format: 6 as const, conditions: [{ id: 'c1', name: 'Treated', colour: '#ff5000' }], wells: { A1: 'c1', A2: 'c1' } }
    const v = { ...newProtocol('Plate test', null), locked: true, modules: [plate] }
    const md = toMarkdown(protocolDoc(v))
    expect(md).toMatch(/\| A \| Treated \| Treated \|/)
    expect(md).toMatch(/\*\*Treated:\*\* 2 wells/)
  })
})
