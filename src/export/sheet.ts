import { conditionsFor } from '../domain/conditions'
import { formatDuration, type Module } from '../domain/modules'
import { showCode, type Experiment, type Project } from '../domain/projects'
import type { ProtocolVersion } from '../domain/protocols'
import { stepsOf } from '../domain/runs'
import { blocksOfModule, type Block } from './document'
import { htmlBlock } from './render'

// V2.8.0: the bench sheet. An experiment's protocol on A4, laid out to be
// written on: a tick box and the step on the left, ruled space on the right,
// and a gap under each step in proportion to how long it takes.
//
// It is a print view, not a record: what was actually done is the run.

export interface SheetStep {
  /** 1, 2, 3 … as the run numbers them. */
  number: number
  day: string | null
  title: string | null
  blocks: Block[]
  /** Minutes by hand, as the builder wrote them. Sets how much room to leave. */
  minutes: number | null
  /** "45 min" or "overnight", shown beside the number. */
  takes: string | null
}

export interface SheetDoc {
  title: string
  /** The experiment's number, when printed from an experiment. */
  code: string | null
  project: string | null
  protocol: string
  /** The planned date, or today. */
  date: string
  steps: SheetStep[]
}

/** How long a step waits, when it does: an incubation or a timer. */
function waitOf(modules: Module[]): number {
  return modules.reduce((m, x) => Math.max(m, x.type === 'incubation' || x.type === 'timer' ? x.seconds : 0), 0)
}

function takesText(minutes: number | null, waitSeconds: number): string | null {
  const parts: string[] = []
  if (minutes) parts.push(`${minutes} min by hand`)
  if (waitSeconds >= 8 * 3600) parts.push('overnight')
  else if (waitSeconds > 0) parts.push(`${formatDuration(waitSeconds)} waiting`)
  return parts.length ? parts.join(' · ') : null
}

export function sheetDoc(protocol: ProtocolVersion, opts: { experiment?: Experiment | null; project?: Project | null; date?: string } = {}): SheetDoc {
  const steps = stepsOf(protocol).map<SheetStep>((s) => {
    const minutes = s.modules.reduce((sum, m) => sum + (m.estimateMinutes ?? 0), 0) || null
    const blocks: Block[] = []
    for (const m of s.modules) blocks.push(...blocksOfModule(m, conditionsFor(protocol.modules, m.id)))
    return {
      number: s.index + 1,
      day: s.day,
      title: s.modules.find((m) => m.title)?.title ?? null,
      blocks,
      minutes,
      takes: takesText(minutes, waitOf(s.modules)),
    }
  })
  const x = opts.experiment
  return {
    title: x?.name ?? protocol.name,
    code: x ? showCode(x.code) : null,
    project: opts.project?.name ?? null,
    protocol: `${protocol.name} · v${protocol.version_no}${protocol.locked ? '' : ' (draft)'}`,
    date: opts.date ?? x?.planned_date ?? new Date().toISOString().slice(0, 10),
    steps,
  }
}

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!)

/**
 * Room to write under a step, in millimetres: a line and a half for a quick
 * one, more where there is real work or a wait to note the time of. Capped so
 * one long step never eats a page on its own.
 */
export function gapFor(step: SheetStep): number {
  const base = 8
  const perMinute = 0.45
  return Math.round(Math.min(44, base + (step.minutes ?? 4) * perMinute))
}

/** The sheet as a whole A4 page, ready for the print dialogue. */
export function toSheetHtml(doc: SheetDoc): string {
  const when = new Date(`${doc.date}T12:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })
  let day: string | null = null
  const rows = doc.steps
    .map((s) => {
      const heading = s.day && s.day !== day ? `<tr class="day"><td colspan="3"><h2>${esc((day = s.day))}</h2></td></tr>` : ''
      if (s.day) day = s.day
      return `${heading}<tr class="step">
  <td class="tick"><span class="box"></span><span class="no">${s.number}</span></td>
  <td class="what">
    ${s.blocks.map(htmlBlock).join('\n')}
    ${s.takes ? `<p class="takes">${esc(s.takes)}</p>` : ''}
    <div class="gap" style="height:${gapFor(s)}mm"></div>
  </td>
  <td class="margin"><div class="rules" style="height:${gapFor(s) + 10}mm"></div></td>
</tr>`
    })
    .join('\n')

  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>${esc(doc.title)}</title>
<style>
  @page { size: A4; margin: 14mm 12mm 16mm; }
  * { box-sizing: border-box; }
  body { font: 10.5pt/1.4 -apple-system, "Helvetica Neue", Arial, sans-serif; color: #0b0b0b; margin: 0; }
  header { display: flex; justify-content: space-between; align-items: flex-end; gap: 12mm; border-bottom: 2px solid #0b0b0b; padding-bottom: 5px; margin-bottom: 8px; }
  h1 { font-size: 16pt; margin: 0; letter-spacing: -0.01em; }
  .code { font-size: 11pt; font-weight: 800; letter-spacing: .04em; }
  .facts { text-align: right; font-size: 9pt; color: #555; white-space: nowrap; }
  .facts b { color: #0b0b0b; }
  .signoff { font-size: 9pt; color: #555; margin: 0 0 8px; }
  .signoff span { display: inline-block; border-bottom: 1px solid #999; min-width: 42mm; margin-right: 10mm; }
  table.sheet { width: 100%; border-collapse: collapse; table-layout: fixed; }
  td { vertical-align: top; padding: 2mm 0; }
  tr.step { break-inside: avoid; border-bottom: 1px solid #e2e2e2; }
  td.tick { padding-right: 2mm; white-space: nowrap; }
  td.tick .box { display: inline-block; width: 4.5mm; height: 4.5mm; border: 1.2px solid #0b0b0b; vertical-align: -1mm; }
  td.tick .no { font-weight: 800; font-size: 10pt; margin-left: 1.5mm; }
  td.what { padding-right: 4mm; }
  td.margin { border-left: 1px dashed #bbb; padding-left: 3mm; }
  .rules { background-image: repeating-linear-gradient(to bottom, transparent 0, transparent 7.9mm, #d8d8d8 7.9mm, #d8d8d8 8mm); }
  h2 { font-size: 11pt; margin: 4mm 0 1mm; text-transform: uppercase; letter-spacing: .06em; }
  tr.day td { border: 0; padding-bottom: 0; }
  h3 { font-size: 10.5pt; margin: 0 0 1mm; }
  p, ul, table, dl { margin: 0 0 1.5mm; }
  p.takes { color: #777; font-size: 8.5pt; }
  table:not(.sheet) { border-collapse: collapse; width: 100%; font-size: 9pt; }
  table:not(.sheet) th, table:not(.sheet) td { border: 1px solid #bbb; padding: 1mm 1.5mm; text-align: left; }
  table:not(.sheet) th { background: #f2f2f2; }
  .tt { font-weight: 700; }
  dl { display: grid; grid-template-columns: auto 1fr; gap: 0 3mm; font-size: 9.5pt; }
  dt { color: #666; }
  dd { margin: 0; font-weight: 600; }
  ul { padding-left: 5mm; }
  ul.ticks { list-style: none; padding-left: 0; }
  ul.ticks .box { display: inline-block; width: 3.4mm; height: 3.4mm; border: 1px solid #0b0b0b; margin-right: 2mm; }
  .note { border-left: 3px solid #0b0b0b; padding: 1mm 2mm; background: #f6f6f6; }
  .note.warning { border-color: #ff5000; background: #fff4ee; }
  code { font-family: ui-monospace, Menlo, Consolas, monospace; font-size: 9pt; }
  mark { background: #ffe9dd; }
  hr { display: none; }
  .colhead { font-size: 8pt; white-space: nowrap; letter-spacing: .08em; text-transform: uppercase; color: #888; border-bottom: 1px solid #0b0b0b; padding-bottom: 1mm; }
  footer { margin-top: 4mm; border-top: 1px solid #ccc; padding-top: 1.5mm; color: #888; font-size: 8pt; }
</style></head>
<body>
<header>
  <div>
    ${doc.code ? `<div class="code">${esc(doc.code)}</div>` : ''}
    <h1>${esc(doc.title)}</h1>
  </div>
  <div class="facts">
    <div><b>${esc(when)}</b></div>
    ${doc.project ? `<div>${esc(doc.project)}</div>` : ''}
    <div>${esc(doc.protocol)}</div>
  </div>
</header>
<p class="signoff">Run by <span></span> Checked by <span></span></p>
<table class="sheet">
  <colgroup><col style="width:13mm"><col><col style="width:54mm"></colgroup>
  <tr><td class="colhead"></td><td class="colhead">Step</td><td class="colhead">Notes and times</td></tr>
  ${rows}
</table>
<footer>${esc(doc.title)} · bench sheet printed ${esc(new Date().toLocaleDateString('en-GB'))} · Axolotl. What was done belongs in the run, not only on this sheet.</footer>
</body></html>`
}
