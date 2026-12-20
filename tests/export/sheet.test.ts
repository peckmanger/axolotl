import { demoRecords } from '../../src/demo/data'
import { toVersion } from '../../src/domain/protocols'
import { toExperiment, toProject } from '../../src/domain/projects'
import { gapFor, sheetDoc, toSheetHtml } from '../../src/export/sheet'

// V2.8.0: the protocol on A4, with room to write.

const records = demoRecords(new Date('2026-12-19T11:00:00Z'))
const row = (kind: string, i: number) => records.filter((r) => r.kind === kind)[i].row
const protocol = toVersion(row('protocol_versions', 1))
const experiment = toExperiment(row('experiments', 1))
const project = toProject(row('projects', 1))

describe('bench sheet', () => {
  it('heads the page with the experiment, and numbers the steps as the run does', () => {
    const doc = sheetDoc(protocol, { experiment, project })
    expect(doc.code).toBe('1-1-2')
    expect(doc.title).toBe(experiment.name)
    expect(doc.project).toBe(project.name)
    expect(doc.protocol).toContain(protocol.name)
    expect(doc.date).toBe(experiment.planned_date)
    expect(doc.steps.map((s) => s.number)).toEqual(doc.steps.map((_, i) => i + 1))
    expect(doc.steps[0].day).toBe('Day 1')
    expect(doc.steps.some((s) => s.day === 'Day 2 · gel')).toBe(true)
  })

  it('says how long a step takes, and leaves more room for a longer one', () => {
    const doc = sheetDoc(protocol)
    const setUp = doc.steps.find((s) => s.minutes === 10)!
    const gel = doc.steps.find((s) => s.minutes === 45)!
    expect(setUp.takes).toBe('10 min by hand')
    expect(gapFor(gel)).toBeGreaterThan(gapFor(setUp))
    for (const s of doc.steps) expect(gapFor(s)).toBeLessThanOrEqual(44)
  })

  it('prints a whole A4 page with a tick box and a ruled margin for every step', () => {
    const steps = sheetDoc(protocol).steps.length
    const html = toSheetHtml(sheetDoc(protocol, { experiment, project }))
    expect(html).toContain('@page { size: A4;')
    expect(html.match(/td class="tick"/g)!.length).toBe(steps)
    expect(html.match(/class="rules"/g)!.length).toBe(steps)
    expect(html).toContain('Run by')
    expect(html).toContain('1-1-2')
    expect(html).toContain('Thaw the polymerase buffer')
    expect(html).not.toContain('<script')
  })

  it('falls back to the protocol itself when there is no experiment', () => {
    const doc = sheetDoc(protocol)
    expect(doc.code).toBeNull()
    expect(doc.title).toBe(protocol.name)
    expect(doc.date).toBe(new Date().toISOString().slice(0, 10))
  })
})
