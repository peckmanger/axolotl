// Planning a gel (V2.24.0): which percentage, which ladder, how long to run
// it, and what goes in each lane.
//
// The honest position on the physics. Over the resolving range of a given
// agarose percentage, how far a fragment runs is close to linear in the
// logarithm of its size, and that is the whole basis of reading a gel against
// a ladder — so the picture places bands that way, and says in the app that
// it is a prediction, not a photograph. Run time comes from a mobility
// constant: at 5 V/cm in a 1 % gel the dye front moves about 7 cm an hour, so
//
//     speed (cm/h) = k · (V/cm) / percent      with k = 1.4
//
// k is a Settings default precisely because it depends on the buffer, the
// tank and the agarose; one real gel is enough to calibrate it, and the
// calibration helper below does that from a measured distance and time.

import { bandPosition, ladderById, type Ladder, type LadderKind } from './ladders'
import { bpLabel } from './enzymes'

/** Agarose percentages and the sizes each one separates, in base pairs. */
export const AGAROSE_RANGES: { percent: number; from: number; to: number }[] = [
  { percent: 0.5, from: 1000, to: 30000 },
  { percent: 0.7, from: 800, to: 12000 },
  { percent: 1.0, from: 500, to: 10000 },
  { percent: 1.2, from: 400, to: 7000 },
  { percent: 1.5, from: 200, to: 3000 },
  { percent: 2.0, from: 50, to: 2000 },
  { percent: 3.0, from: 10, to: 1000 },
]

export interface GelRules {
  /** Field strength, volts per centimetre of gel (electrode to electrode). */
  voltsPerCm: number
  /** How far the electrodes are apart, cm — what the voltage is divided by. */
  tankCm: number
  /** How far the smallest band should run before the gel is stopped, cm. */
  runCm: number
  /** Mobility constant k in speed = k · (V/cm) / percent, cm/h. */
  k: number
  /**
   * An uncut plasmid is supercoiled, and supercoiled DNA runs ahead of
   * linear DNA of the same length: it behaves like a shorter fragment. This
   * is the apparent size as a fraction of the true length (V2.25.0).
   */
  supercoiledFactor: number
  /** The nicked, open-circular form in the same prep runs behind linear DNA. */
  openCircleFactor: number
  /**
   * How fast both factors grow with the plasmid (V2.31.0): each is multiplied
   * by (length / 3 kb) to this power. 0 keeps them the same at every size.
   */
  uncutSizeShift: number
}

export const GEL_DEFAULTS: GelRules = {
  voltsPerCm: 5,
  tankCm: 20,
  runCm: 6,
  k: 1.4,
  supercoiledFactor: 0.7,
  openCircleFactor: 1.5,
  uncutSizeShift: 0.15,
}

/** The plasmid length the two uncut factors are given for. */
export const UNCUT_REFERENCE_BP = 3000

/**
 * The three bands of an uncut plasmid prep, fastest first, as apparent sizes
 * against a linear ladder (V2.31.0; two bands in V2.25.0).
 *
 * The supercoiled form is compact and runs ahead of its length, the nicked,
 * open circle drags behind it, and whatever broke into a linear molecule runs
 * where its length says.
 *
 * The literature gives the order and the trend, not a table of ratios:
 * large circles lose their lead, and beyond some size (smaller at a higher
 * percentage) supercoiled DNA is overtaken by linear DNA (Mickel, Arena &
 * Bauer 1977, Nucleic Acids Res 4:1465; Johnson & Grossman 1977, Biochemistry
 * 16:4217). So both factors grow with length. The defaults are estimates:
 * 0.7 and 1.5 at 3 kb, about 0.84 and 1.8 at 10 kb, with supercoiled and
 * linear level near 30 kb. All three numbers are in Settings.
 */
export function uncutForms(bp: number, rules: GelRules = GEL_DEFAULTS): { label: string; apparent: number }[] {
  if (!(bp > 0)) return []
  const growth = (bp / UNCUT_REFERENCE_BP) ** rules.uncutSizeShift
  return [
    { label: 'supercoiled', apparent: Math.round(bp * rules.supercoiledFactor * growth) },
    { label: 'linear', apparent: bp },
    { label: 'open circle', apparent: Math.round(bp * rules.openCircleFactor * growth) },
  ].sort((a, b) => a.apparent - b.apparent)
}

/** "≈2.10 kb supercoiled + 3.00 kb linear + ≈4.50 kb open circle": the lane in words. */
export function uncutLabel(bp: number, rules: GelRules = GEL_DEFAULTS): string {
  return uncutForms(bp, rules)
    .map((f) => `${f.label === 'linear' ? '' : '≈'}${bpLabel(f.apparent)} ${f.label}`)
    .join(' + ')
}

/**
 * The percentage whose resolving range sits closest around the fragments.
 *
 * Several percentages often cover a set of sizes, and the useful one is the
 * one whose range is centred on them: the fragments then sit in the middle of
 * the gel, where the spacing is widest, rather than squashed at one end. Both
 * the range and the fragments are compared by their geometric centre, because
 * migration goes by the logarithm of size — 1 kb is as far from 3 kb as 3 kb
 * is from 9 kb.
 *
 * Where no single percentage covers the whole spread, the one that misses
 * fewest sizes is suggested and the caller is told, so the app can say that
 * one gel will not do it.
 */
export function suggestPercent(sizes: number[]): { percent: number; covers: boolean; missed: number[] } {
  const clean = sizes.filter((s) => s > 0)
  if (!clean.length) return { percent: 1.0, covers: true, missed: [] }
  const centre = Math.sqrt(Math.min(...clean) * Math.max(...clean))
  const covering = AGAROSE_RANGES.filter((r) => clean.every((s) => s >= r.from && s <= r.to))
  if (covering.length) {
    const best = covering
      .map((r) => ({ r, off: Math.abs(Math.log(Math.sqrt(r.from * r.to) / centre)) }))
      .sort((a, b) => a.off - b.off)[0]
    return { percent: best.r.percent, covers: true, missed: [] }
  }
  let best = AGAROSE_RANGES[0]
  let bestMissed = clean
  for (const r of AGAROSE_RANGES) {
    const missed = clean.filter((s) => s < r.from || s > r.to)
    if (missed.length < bestMissed.length) {
      best = r
      bestMissed = missed
    }
  }
  return { percent: best.percent, covers: false, missed: bestMissed }
}

/**
 * The ladder whose bands bracket these sizes most closely: it must span them
 * if it can, and among those that do, the one with the most bands inside the
 * range wins, because that is the one you can actually read against.
 */
export function suggestLadder(sizes: number[], ladders: Ladder[], kind: LadderKind = 'dna'): Ladder | undefined {
  const clean = sizes.filter((s) => s > 0)
  const pool = ladders.filter((l) => l.kind === kind)
  if (!pool.length) return undefined
  if (!clean.length) return pool[0]
  const lo = Math.min(...clean)
  const hi = Math.max(...clean)
  const score = (l: Ladder) => {
    const max = Math.max(...l.bands)
    const min = Math.min(...l.bands)
    const spans = max >= hi && min <= lo
    const inside = l.bands.filter((b) => b >= lo / 2 && b <= hi * 2).length
    return (spans ? 1000 : 0) + inside
  }
  return [...pool].sort((a, b) => score(b) - score(a))[0]
}

/** How fast the front moves, cm/h, for a percentage and a field. */
export const gelSpeed = (percent: number, rules: GelRules = GEL_DEFAULTS): number =>
  percent > 0 ? (rules.k * rules.voltsPerCm) / percent : 0

export interface RunEstimate {
  minutes: number
  speedCmPerHour: number
  volts: number
  note: string
}

/** How long to run a gel, and at what voltage on the dial. */
export function runEstimate(percent: number, rules: GelRules = GEL_DEFAULTS): RunEstimate {
  const speed = gelSpeed(percent, rules)
  const minutes = speed > 0 ? Math.round((rules.runCm / speed) * 60) : 0
  return {
    minutes,
    speedCmPerHour: speed,
    volts: Math.round(rules.voltsPerCm * rules.tankCm),
    note: `${percent} % at ${rules.voltsPerCm} V/cm moves the front about ${speed.toFixed(1)} cm an hour; ${rules.runCm} cm takes ${minutes} min.`,
  }
}

/** k from one real gel: a measured distance, the time it took, the percentage and the field. */
export function calibrateK(cm: number, minutes: number, percent: number, voltsPerCm: number): number | null {
  if (!(cm > 0) || !(minutes > 0) || !(percent > 0) || !(voltsPerCm > 0)) return null
  const speed = cm / (minutes / 60)
  return Number(((speed * percent) / voltsPerCm).toFixed(2))
}

/** Where a band sits in the lane, 0 at the well and 1 at the bottom, against a ladder. */
export function bandRf(size: number, ladderId: string | undefined): number {
  const ladder = ladderById(ladderId)
  return ladder ? bandPosition(size, ladder) : 0.5
}

// ------------------------------------------------------------------ lanes

export interface PlannedLane {
  /** What goes in the lane. */
  sample: string
  /** The sizes expected in it, bp. */
  sizes: number[]
  /** Overrides how those sizes are written, where a plain list would mislead. */
  expected?: string
  ladder?: boolean
  /** A control lane, drawn dimmer and labelled as such. */
  control?: boolean
  note?: string
}

export interface LanePlanSource {
  /** The step or element this gel analyses, in plain words. */
  what: string
  /** One entry per thing loaded: a digest, a PCR product, an arm of the conditions. */
  samples: { name: string; sizes: number[]; control?: boolean; note?: string; expected?: string }[]
}

/**
 * The loading pattern: ladder first, then every sample in the order the steps
 * made them, then the controls, then the ladder again when the gel is wide
 * enough for it to help (over eight lanes, a band at the far edge is hard to
 * read against a single ladder on the left).
 */
export function planLanes(source: LanePlanSource, ladderName = 'Ladder'): PlannedLane[] {
  const samples = source.samples.filter((s) => !s.control)
  const controls = source.samples.filter((s) => s.control)
  const lanes: PlannedLane[] = [{ sample: ladderName, sizes: [], ladder: true }]
  for (const s of samples) lanes.push({ sample: s.name, sizes: s.sizes, note: s.note, expected: s.expected })
  for (const s of controls) lanes.push({ sample: s.name, sizes: s.sizes, control: true, note: s.note, expected: s.expected })
  if (lanes.length > 9) lanes.push({ sample: ladderName, sizes: [], ladder: true })
  return lanes
}

/** "1.2 kb + 4.1 kb" — the sizes expected in one lane, as the lane plan writes them. */
export const expectedLabel = (sizes: number[]): string =>
  sizes
    .filter((s) => s > 0)
    .sort((a, b) => b - a)
    .map((s) => bpLabel(s))
    .join(' + ')

/** Two bands closer than this fraction of the lane cannot be told apart by eye. */
export const RESOLUTION_LIMIT = 0.04

/** Pairs of expected sizes that will not separate on this gel, so the plan can say so. */
export function unresolvable(sizes: number[], ladderId: string | undefined): [number, number][] {
  const sorted = [...new Set(sizes.filter((s) => s > 0))].sort((a, b) => b - a)
  const out: [number, number][] = []
  for (let i = 0; i < sorted.length - 1; i++) {
    const a = bandRf(sorted[i], ladderId)
    const b = bandRf(sorted[i + 1], ladderId)
    if (Math.abs(a - b) < RESOLUTION_LIMIT) out.push([sorted[i], sorted[i + 1]])
  }
  return out
}
