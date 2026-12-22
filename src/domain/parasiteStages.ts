// Parasite stages (V2.28.0). A culture of an intraerythrocytic parasite is
// not only a number: where it is in its cycle decides what you can do with it
// today. A ring-stage culture is what you invade with and what you sorbitol
// synchronise; a schizont culture is hours from rupturing.
//
// So a culture belongs to a parasite line, a line carries its cycle length and
// its stages with their durations, and from the last stage you wrote down the
// app says which stage it is in now and when the next one starts — the same
// kind of estimate as the parasitaemia projection, and shown as an estimate.
//
// The lines live in Settings, as one synced setting, because they are facts
// about the parasite rather than about one culture, and the phone has to know
// them too.

export interface ParasiteStage {
  id: string
  name: string
  /** How long this stage lasts, in hours. */
  hours: number
}

export interface ParasiteLine {
  id: string
  name: string
  /** The whole cycle, in hours. The stages are fitted into it. */
  cycleHours: number
  stages: ParasiteStage[]
  notes?: string | null
}

/**
 * The four blood stages, as presets. Durations are the usual textbook split
 * of a 48 h Plasmodium falciparum cycle; they are editable, because every
 * line in every lab drifts from the book.
 */
export const FALCIPARUM_STAGES: ParasiteStage[] = [
  { id: 'ring', name: 'Ring', hours: 22 },
  { id: 'early_troph', name: 'Early trophozoite', hours: 8 },
  { id: 'late_troph', name: 'Late trophozoite', hours: 8 },
  { id: 'schizont', name: 'Schizont', hours: 10 },
]

export const DEFAULT_LINES: ParasiteLine[] = [
  { id: 'falciparum', name: 'P. falciparum (48 h)', cycleHours: 48, stages: FALCIPARUM_STAGES, notes: null },
]

const newId = () => crypto.randomUUID()

export function newLine(name = 'New line'): ParasiteLine {
  return { id: newId(), name, cycleHours: 48, stages: FALCIPARUM_STAGES.map((s) => ({ ...s, id: newId() })), notes: null }
}

export function newStage(name = 'Stage', hours = 12): ParasiteStage {
  return { id: newId(), name, hours }
}

/** Reads lines out of whatever the setting holds, dropping anything unusable. */
export function cleanLines(value: unknown): ParasiteLine[] {
  const raw = Array.isArray(value) ? value : Array.isArray((value as { lines?: unknown })?.lines) ? ((value as { lines: unknown[] }).lines) : null
  if (!raw) return DEFAULT_LINES.map((l) => ({ ...l, stages: l.stages.map((s) => ({ ...s })) }))
  const lines: ParasiteLine[] = []
  for (const item of raw) {
    const l = (item ?? {}) as Record<string, unknown>
    const id = typeof l.id === 'string' && l.id ? l.id : newId()
    const name = String(l.name ?? '').trim()
    if (!name) continue
    const cycle = Number(l.cycleHours)
    const stages: ParasiteStage[] = (Array.isArray(l.stages) ? l.stages : [])
      .map((s) => (s ?? {}) as Record<string, unknown>)
      .filter((s) => String(s.name ?? '').trim())
      .map((s) => ({
        id: typeof s.id === 'string' && s.id ? s.id : newId(),
        name: String(s.name).trim(),
        hours: Number.isFinite(Number(s.hours)) && Number(s.hours) > 0 ? Number(s.hours) : 1,
      }))
    lines.push({
      id,
      name,
      cycleHours: Number.isFinite(cycle) && cycle > 0 ? cycle : stages.reduce((n, s) => n + s.hours, 0) || 48,
      stages,
      notes: typeof l.notes === 'string' && l.notes.trim() ? l.notes.trim() : null,
    })
  }
  return lines.length ? lines : DEFAULT_LINES.map((l) => ({ ...l, stages: l.stages.map((s) => ({ ...s })) }))
}

/** The stages' own durations added up. Shown beside the cycle so a mismatch is visible. */
export const stagesHours = (line: ParasiteLine) => line.stages.reduce((n, s) => n + s.hours, 0)

/**
 * Where each stage sits in the cycle. The stages are laid end to end from the
 * start of the cycle; if they come to less than the cycle, the last one is
 * stretched to the end, and if they come to more, they are squeezed in
 * proportion, so the cycle length always wins. That way a line whose stage
 * durations have not been corrected still predicts sensibly.
 */
export function stageWindows(line: ParasiteLine): { stage: ParasiteStage; from: number; to: number }[] {
  const total = stagesHours(line)
  if (!line.stages.length || total <= 0) return []
  const scale = total > line.cycleHours ? line.cycleHours / total : 1
  const out: { stage: ParasiteStage; from: number; to: number }[] = []
  let at = 0
  for (const [i, stage] of line.stages.entries()) {
    const last = i === line.stages.length - 1
    const to = last ? line.cycleHours : Math.min(at + stage.hours * scale, line.cycleHours)
    out.push({ stage, from: at, to })
    at = to
  }
  return out
}

/** How many hours into the cycle a stage begins. */
export function stageStart(line: ParasiteLine, stageId: string): number | null {
  const w = stageWindows(line).find((x) => x.stage.id === stageId || x.stage.name.toLowerCase() === stageId.toLowerCase())
  return w ? w.from : null
}

/** The stage at a given number of hours into the cycle. */
export function stageAtHour(line: ParasiteLine, hours: number): ParasiteStage | null {
  const windows = stageWindows(line)
  if (!windows.length) return null
  const into = ((hours % line.cycleHours) + line.cycleHours) % line.cycleHours
  return (windows.find((w) => into >= w.from && into < w.to) ?? windows[windows.length - 1]).stage
}

export interface StagePrediction {
  /** Where it is now. */
  stage: ParasiteStage
  /** Hours into that stage. */
  hoursIn: number
  /** What comes next, and when. */
  next: ParasiteStage
  nextAt: Date
  /** Whole cycles since the stage was written down (rupture and re-invasion). */
  cycles: number
  /** How long ago the stage was recorded, in hours. */
  since: number
}

/** Past this, carrying a stage forward is guesswork, as with the parasitaemia. */
export const PREDICT_WITHIN_HOURS = 72

/**
 * Which stage the culture is in now, from the last stage you wrote down and
 * when. Null when there is nothing to go on, or the reading is so old that
 * the answer would be invented: four cycles of drift makes the hour
 * meaningless.
 */
export function predictStage(line: ParasiteLine, seen: { stage: string; at: string | Date }, now: Date = new Date()): StagePrediction | null {
  const windows = stageWindows(line)
  if (!windows.length) return null
  const start = stageStart(line, seen.stage)
  if (start === null) return null
  const seenAt = seen.at instanceof Date ? seen.at : new Date(seen.at)
  const since = (now.getTime() - seenAt.getTime()) / 3_600_000
  if (!Number.isFinite(since) || since < 0 || since > PREDICT_WITHIN_HOURS) return null
  // The stage was written down at some point inside its window; the honest
  // assumption is the middle of it, so the prediction is not systematically
  // early or late.
  const seenWindow = windows.find((w) => w.from === start)!
  const at = start + (seenWindow.to - seenWindow.from) / 2 + since
  const into = ((at % line.cycleHours) + line.cycleHours) % line.cycleHours
  const current = windows.find((w) => into >= w.from && into < w.to) ?? windows[windows.length - 1]
  const idx = windows.indexOf(current)
  const next = windows[(idx + 1) % windows.length]
  const hoursToNext = current.to - into
  return {
    stage: current.stage,
    hoursIn: into - current.from,
    next: next.stage,
    nextAt: new Date(now.getTime() + hoursToNext * 3_600_000),
    cycles: Math.floor(at / line.cycleHours),
    since,
  }
}

/** "Late trophozoite, about 3 h in · schizont from 14:20" for the culture page. */
export function stageText(p: StagePrediction): string {
  const hour = p.nextAt.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })
  const inWords = p.hoursIn < 1 ? 'just started' : `about ${Math.round(p.hoursIn)} h in`
  return `${p.stage.name}, ${inWords} · ${p.next.name.toLowerCase()} from ${hour}`
}

/** The line a culture belongs to, falling back to the only line when there is just one. */
export function lineFor(culture: { parasite_line?: string | null }, lines: ParasiteLine[]): ParasiteLine | null {
  if (culture.parasite_line) {
    const found = lines.find((l) => l.id === culture.parasite_line)
    if (found) return found
  }
  return lines.length === 1 ? lines[0] : null
}
