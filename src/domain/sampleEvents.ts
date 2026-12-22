import type { Sample } from './samples'

// The history on a sample's page (V2.16.0): what happened to this tube and
// when. Events are only ever added, never changed — a history you can edit
// is not a history — so the list is also what the freeze-thaw count is
// counted from.

export const EVENT_KINDS = ['made', 'moved', 'measured', 'split', 'out', 'back', 'used', 'retired', 'note'] as const
export type EventKind = (typeof EVENT_KINDS)[number]

export interface SampleEvent {
  id: string
  sample_id: string
  kind: EventKind
  /** One line, already written out: "Put in F3 · gDNA · B4". */
  text: string
  run_ref: string | null
  experiment_ref: string | null
  at: string
}

const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v : null)

export function toEvent(d: Record<string, unknown>): SampleEvent {
  return {
    id: String(d.id),
    sample_id: String(d.sample_id ?? ''),
    kind: EVENT_KINDS.includes(d.kind as EventKind) ? (d.kind as EventKind) : 'note',
    text: String(d.text ?? ''),
    run_ref: str(d.run_ref),
    experiment_ref: str(d.experiment_ref),
    at: str(d.at) ?? new Date().toISOString(),
  }
}

export const eventRow = (e: SampleEvent) => ({ ...e })

export function newEvent(sample: Pick<Sample, 'id'>, kind: EventKind, text: string, where: { run_ref?: string | null; experiment_ref?: string | null } = {}): SampleEvent {
  return {
    id: crypto.randomUUID(),
    sample_id: sample.id,
    kind,
    text: text.trim().slice(0, 400),
    run_ref: where.run_ref ?? null,
    experiment_ref: where.experiment_ref ?? null,
    at: new Date().toISOString(),
  }
}

/** One sample's history, newest first. */
export const historyOf = (events: SampleEvent[], sampleId: string) =>
  events.filter((e) => e.sample_id === sampleId).sort((a, b) => b.at.localeCompare(a.at))

/**
 * How many times the tube has been thawed: one for every time it came out of
 * the freezer. The count is kept on the sample as well, because the phone
 * shows it before the events have synced, but this is what it means.
 */
export const thawsIn = (events: SampleEvent[], sampleId: string) => events.filter((e) => e.sample_id === sampleId && e.kind === 'out').length

/** The experiments this tube has been used in, newest first, without repeats. */
export function usedIn(events: SampleEvent[], sampleId: string): { experiment_ref: string; at: string }[] {
  const seen = new Set<string>()
  const out: { experiment_ref: string; at: string }[] = []
  for (const e of historyOf(events, sampleId)) {
    if (e.kind !== 'used' || !e.experiment_ref || seen.has(e.experiment_ref)) continue
    seen.add(e.experiment_ref)
    out.push({ experiment_ref: e.experiment_ref, at: e.at })
  }
  return out
}

export interface Family {
  parent: Sample | null
  /** Samples made from this one, oldest number first. */
  children: Sample[]
  /** Other samples made from the same parent. */
  siblings: Sample[]
}

/** Where a sample sits among the others: its parent, its aliquots, its siblings. */
export function familyOf(samples: Sample[], sample: Sample): Family {
  const live = samples.filter((s) => !s.deleted_at)
  const byNumber = (a: Sample, b: Sample) => a.number - b.number
  return {
    parent: live.find((s) => s.id === sample.parent_id) ?? null,
    children: live.filter((s) => s.parent_id === sample.id).sort(byNumber),
    siblings: sample.parent_id ? live.filter((s) => s.parent_id === sample.parent_id && s.id !== sample.id).sort(byNumber) : [],
  }
}

/** The line of parents above a sample, nearest first. Stops at a loop. */
export function ancestryOf(samples: Sample[], sample: Sample): Sample[] {
  const out: Sample[] = []
  const seen = new Set([sample.id])
  let at: Sample | undefined = sample
  while (at?.parent_id && !seen.has(at.parent_id)) {
    seen.add(at.parent_id)
    at = samples.find((s) => s.id === at?.parent_id)
    if (!at) break
    out.push(at)
  }
  return out
}
