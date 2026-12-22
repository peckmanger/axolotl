import type { Module } from './modules'
import type { Run } from './runs'
import { snapshotOf, stepsOf } from './runs'
import { moduleSummary } from './modules'
import type { SampleKind } from './samples'

// What a run made (V2.14.0).
//
// #Tube, #Fragment, #Sample and #Plate stop being only text. Every counter a
// protocol wrote — {{Tube 3}}, and {{Tube 3a}} once conditions split it per
// arm — is something the run physically produced, so at the end the run can
// offer them all and ask which are worth keeping. The ones you keep become
// samples with numbers; the rest stay recorded inside the experiment as
// intermediates, which is what they are.

/** The counters that stand for something you could put in a freezer. */
export const OUTPUT_COUNTERS = ['Tube', 'Fragment', 'Sample', 'Plate'] as const
export type OutputCounter = (typeof OUTPUT_COUNTERS)[number]

/** What each counter usually holds, so the kind is filled in for you. */
export const COUNTER_KIND: Record<OutputCounter, SampleKind> = {
  Tube: 'other',
  Fragment: 'dna',
  Sample: 'other',
  Plate: 'bacteria',
}

export interface RunOutput {
  /** Unique within the experiment: the run and the label together. */
  id: string
  run_id: string
  /** The protocol that made it. */
  protocol: string
  counter: OutputCounter
  /** "Tube 3", or "Tube 3a" once conditions have split it per arm. */
  label: string
  kind: SampleKind
  /** The step it first appears in, numbered from 1, and what that step says. */
  stepNo: number | null
  stepText: string | null
}

const COUNTER = /\{\{(Tube|Fragment|Sample|Plate) (\d+[a-z]?)\}\}/g

/** Every piece of text in a module that a person could have typed a # into. */
export function textsOf(m: Module): string[] {
  switch (m.type) {
    case 'text':
    case 'callout':
      return [m.body]
    case 'checklist':
      return m.items
    case 'timer':
      return [m.label, m.note ?? '']
    case 'incubation':
      return [m.note ?? '']
    case 'imaging':
      return [m.settings ?? '', m.note ?? '']
    case 'table':
      return m.rows.flat()
    case 'reagent':
      return [m.name, m.note ?? '']
    default:
      return [m.title ?? '']
  }
}

/** What one run made, in the order the protocol names them. */
export function outputsOfRun(run: Run): RunOutput[] {
  const version = snapshotOf(run)
  const out: RunOutput[] = []
  const seen = new Set<string>()
  for (const step of stepsOf(version)) {
    for (const m of step.modules) {
      for (const text of textsOf(m)) {
        for (const [, name, n] of text.matchAll(COUNTER)) {
          const label = `${name} ${n}`
          if (seen.has(label)) continue
          seen.add(label)
          out.push({
            id: `${run.id}:${label}`,
            run_id: run.id,
            protocol: version.name,
            counter: name as OutputCounter,
            label,
            kind: COUNTER_KIND[name as OutputCounter],
            stepNo: step.index + 1,
            stepText: moduleSummary(step.modules[0]),
          })
        }
      }
    }
  }
  return out.sort(byLabel)
}

/** Everything an experiment's runs made, run by run, oldest run first. */
export function outputsOfExperiment(runs: Run[]): { run: Run; protocol: string; outputs: RunOutput[] }[] {
  return runs
    .filter((r) => r.status === 'finished')
    .sort((a, b) => a.started_at.localeCompare(b.started_at))
    .map((run) => ({ run, protocol: snapshotOf(run).name, outputs: outputsOfRun(run) }))
    .filter((g) => g.outputs.length > 0)
}

function byLabel(a: RunOutput, b: RunOutput) {
  const order = (o: RunOutput) => OUTPUT_COUNTERS.indexOf(o.counter)
  if (order(a) !== order(b)) return order(a) - order(b)
  const n = (o: RunOutput) => parseInt(o.label.replace(/\D+/g, ''), 10) || 0
  return n(a) - n(b) || a.label.localeCompare(b.label)
}

/**
 * What a run entry of kind 'outputs' holds: which labels were kept, and the
 * sample each became. The ones that are not here were left as intermediates.
 */
export interface OutputsDecision {
  kept: { label: string; sample_id: string }[]
  /** Labels looked at and deliberately not kept. */
  dropped: string[]
}

export function toDecision(body: Record<string, unknown>): OutputsDecision {
  const kept = Array.isArray(body.kept) ? body.kept : []
  const dropped = Array.isArray(body.dropped) ? body.dropped : []
  return {
    kept: kept
      .filter((k): k is { label: string; sample_id: string } => !!k && typeof k === 'object' && typeof (k as { label?: unknown }).label === 'string')
      .map((k) => ({ label: String(k.label), sample_id: String(k.sample_id ?? '') })),
    dropped: dropped.filter((d): d is string => typeof d === 'string'),
  }
}

/** The outputs of an experiment that have not been decided on yet. */
export function undecided(groups: { outputs: RunOutput[] }[], decisions: OutputsDecision[]): RunOutput[] {
  const done = new Set<string>()
  for (const d of decisions) {
    for (const k of d.kept) done.add(k.label)
    for (const l of d.dropped) done.add(l)
  }
  return groups.flatMap((g) => g.outputs).filter((o) => !done.has(o.label))
}
