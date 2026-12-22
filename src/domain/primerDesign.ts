// Primer design (V2.23.0): pick candidate primers from a template, score
// them the way Primer3 does, and check that the pair does not also prime
// somewhere else on the very plasmid it is being run on.
//
// What this is, and what it is not. Primer3 has twenty years of thermodynamic
// alignment code behind its dimer and hairpin scores; this does not pretend to
// that. What it does is:
//
//   * enumerate every oligo of an allowed length at every allowed start,
//     on both sides of the region to be amplified;
//   * reject the ones that break a hard rule (Tm, GC, a run of one base, no
//     GC clamp, a 3' end that folds back on itself);
//   * score the rest against the ideal with Primer3's own objective function
//     (weighted distance from the optimum, per parameter);
//   * pair them up, add the pair's own penalties (Tm difference, product
//     size, 3' complementarity between the two), and rank;
//   * search the whole template for other places each primer would sit,
//     allowing up to two mismatches, and flag a pair that misprimes.
//
// Every number in DESIGN_DEFAULTS is Primer3's default, and all of them are
// editable in Settings → Calculation rules, so nothing here is hidden.

import { cleanSequence, gcPercent, reverseComplement } from './enzymes'
import { DEFAULT_TM_CONDITIONS, tmOf, type TmConditions } from './tm'

export interface DesignRules {
  minLength: number
  optLength: number
  maxLength: number
  minTm: number
  optTm: number
  maxTm: number
  minGc: number
  optGc: number
  maxGc: number
  /** Longest run of one base allowed (Primer3's PRIMER_MAX_POLY_X). */
  maxPolyX: number
  /** At least this many G or C in the last five bases. 0 turns the clamp off. */
  gcClamp: number
  /** No more than this many G or C in the last five bases, so the 3' end does not stick too hard. */
  maxGcClamp: number
  /** Biggest Tm difference between the two primers of a pair, °C. */
  maxPairTmDiff: number
  /** Longest self-complementary stretch allowed at the 3' end, bases. */
  maxSelf3: number
  /** Mismatches allowed when hunting for a second binding site. */
  misprimeMismatches: number
  productMin: number
  productMax: number
}

export const DESIGN_DEFAULTS: DesignRules = {
  minLength: 18,
  optLength: 20,
  maxLength: 27,
  minTm: 57,
  optTm: 60,
  maxTm: 63,
  minGc: 20,
  optGc: 50,
  maxGc: 80,
  maxPolyX: 5,
  gcClamp: 1,
  maxGcClamp: 3,
  maxPairTmDiff: 3,
  maxSelf3: 4,
  misprimeMismatches: 2,
  productMin: 200,
  productMax: 2000,
}

/** Primer3's objective weights, as its own documentation lists them. */
export const WEIGHTS = {
  tmBelow: 1,
  tmAbove: 1,
  sizeBelow: 1,
  sizeAbove: 0.1,
  gcBelow: 0.01,
  gcAbove: 0.01,
  pairTmDiff: 1,
  productSize: 0.05,
  self3: 0.5,
  misprime: 8,
}

/** The longest run of one base, e.g. GGGG = 4. */
export function longestRun(seq: string): number {
  let best = 0
  let run = 0
  for (let i = 0; i < seq.length; i++) {
    run = i > 0 && seq[i] === seq[i - 1] ? run + 1 : 1
    if (run > best) best = run
  }
  return best
}

/** How many G or C sit in the last `n` bases. */
export const clampBases = (seq: string, n = 5): number => (seq.slice(-n).match(/[GC]/g) ?? []).length

/**
 * How far a primer's own 3' end can pair with itself: the longest stretch at
 * the 3' end that is complementary to somewhere else in the same oligo, in
 * the orientation that would let it extend on itself. Bases, not kcal — it is
 * a screen, not a thermodynamic alignment, and it is read as such everywhere.
 */
export function self3Prime(sequence: string): number {
  const seq = cleanSequence(sequence)
  const rc = reverseComplement(seq)
  for (let len = Math.min(10, seq.length); len >= 3; len--) {
    const tail = seq.slice(seq.length - len)
    // The 3' tail pairs with something when that tail appears in the primer's
    // own reverse complement: either with a stretch further up the same
    // molecule (a hairpin) or, when the tail is its own reverse complement,
    // with the 3' end of a second copy of the primer (a self-dimer). Both end
    // the same way — the polymerase extends the primer on itself — so both
    // count here.
    if (rc.includes(tail)) return len
  }
  return 0
}

/** The longest 3'-end stretch of A that is complementary to B: the pair's dimer screen. */
export function pair3Prime(a: string, b: string): number {
  const x = cleanSequence(a)
  const y = cleanSequence(b)
  for (let len = Math.min(10, x.length, y.length); len >= 3; len--) {
    const tail = x.slice(x.length - len)
    if (reverseComplement(y).includes(tail)) return len
  }
  return 0
}

export interface Candidate {
  sequence: string
  /** 1-based first base on the template, in template coordinates. */
  at: number
  strand: 1 | -1
  length: number
  tm: number
  gc: number
  polyX: number
  clamp: number
  self3: number
  /** Primer3-style penalty; smaller is better. */
  penalty: number
  /** Other places on the template this primer would sit, within the mismatch allowance. */
  misprimes: number
}

/** Why a candidate was thrown out, so the designer can say "nothing passed, and here is why". */
export type RejectReason = 'tm' | 'gc' | 'polyX' | 'clamp' | 'self3' | 'ambiguous'

function penaltyOf(c: { tm: number; gc: number; length: number; self3: number }, r: DesignRules): number {
  const tmP = c.tm < r.optTm ? WEIGHTS.tmBelow * (r.optTm - c.tm) : WEIGHTS.tmAbove * (c.tm - r.optTm)
  const sizeP = c.length < r.optLength ? WEIGHTS.sizeBelow * (r.optLength - c.length) : WEIGHTS.sizeAbove * (c.length - r.optLength)
  const gcP = c.gc < r.optGc ? WEIGHTS.gcBelow * (r.optGc - c.gc) : WEIGHTS.gcAbove * (c.gc - r.optGc)
  return tmP + sizeP + gcP + WEIGHTS.self3 * c.self3
}

/**
 * Every place a primer would bind a template, allowing up to `mismatches`,
 * counted on both strands. The last five bases are treated as untouchable:
 * a mismatch right at the 3' end usually stops extension, so a site with one
 * there is not a mispriming site in practice.
 */
export function bindingSites(primer: string, template: string, circular: boolean, mismatches: number): { at: number; strand: 1 | -1; mismatches: number }[] {
  const p = cleanSequence(primer)
  const seq = cleanSequence(template)
  if (p.length < 8 || !seq.length) return []
  const n = seq.length
  const out: { at: number; strand: 1 | -1; mismatches: number }[] = []
  for (const [needle, strand] of [
    [p, 1],
    [reverseComplement(p), -1],
  ] as [string, 1 | -1][]) {
    const last = circular ? n - 1 : n - needle.length
    for (let start = 0; start <= last; start++) {
      let miss = 0
      let ok = true
      for (let k = 0; k < needle.length; k++) {
        const i = start + k
        if (!circular && i >= n) {
          ok = false
          break
        }
        if (seq[i % n] !== needle[k]) {
          // On the forward strand the 3' end is the last base of the needle;
          // on the reverse strand the primer's 3' end is its first base.
          const fromThreePrime = strand === 1 ? needle.length - 1 - k : k
          if (fromThreePrime < 5) {
            ok = false
            break
          }
          miss++
          if (miss > mismatches) {
            ok = false
            break
          }
        }
      }
      if (ok) out.push({ at: start + 1, strand, mismatches: miss })
    }
  }
  return out.sort((a, b) => a.mismatches - b.mismatches || a.at - b.at)
}

/**
 * Candidates on one side. `from`/`to` are 1-based, inclusive, and say where
 * a primer's 5' end may sit; `strand` 1 means the forward primer (reads the
 * template as written), −1 the reverse one (reads the other strand).
 */
export function candidates(
  template: string,
  from: number,
  to: number,
  strand: 1 | -1,
  rules: DesignRules = DESIGN_DEFAULTS,
  cond: Partial<TmConditions> = {},
): { ok: Candidate[]; rejected: Record<RejectReason, number> } {
  const seq = cleanSequence(template)
  const ok: Candidate[] = []
  const rejected: Record<RejectReason, number> = { tm: 0, gc: 0, polyX: 0, clamp: 0, self3: 0, ambiguous: 0 }
  const start = Math.max(1, Math.min(from, to))
  const end = Math.min(seq.length, Math.max(from, to))
  for (let at = start; at <= end; at++) {
    for (let len = rules.minLength; len <= rules.maxLength; len++) {
      // Forward: the oligo runs 5'→3' along the template from `at`.
      // Reverse: it is the complement of the window ending at `at`.
      const window = strand === 1 ? seq.slice(at - 1, at - 1 + len) : seq.slice(Math.max(0, at - len), at)
      if (window.length < len) continue
      const sequence = strand === 1 ? window : reverseComplement(window)
      if (/[^ACGT]/.test(sequence)) {
        rejected.ambiguous++
        continue
      }
      const tm = tmOf(sequence, 'nn', { ...DEFAULT_TM_CONDITIONS, ...cond })
      if (tm === null) {
        rejected.ambiguous++
        continue
      }
      if (tm < rules.minTm || tm > rules.maxTm) {
        rejected.tm++
        continue
      }
      const gc = gcPercent(sequence)
      if (gc < rules.minGc || gc > rules.maxGc) {
        rejected.gc++
        continue
      }
      const polyX = longestRun(sequence)
      if (polyX > rules.maxPolyX) {
        rejected.polyX++
        continue
      }
      const clamp = clampBases(sequence)
      if (clamp < rules.gcClamp || clamp > rules.maxGcClamp) {
        rejected.clamp++
        continue
      }
      const s3 = self3Prime(sequence)
      if (s3 > rules.maxSelf3) {
        rejected.self3++
        continue
      }
      ok.push({
        sequence,
        at: strand === 1 ? at : Math.max(1, at - len + 1),
        strand,
        length: len,
        tm,
        gc,
        polyX,
        clamp,
        self3: s3,
        penalty: penaltyOf({ tm, gc, length: len, self3: s3 }, rules),
        misprimes: 0,
      })
    }
  }
  return { ok: ok.sort((a, b) => a.penalty - b.penalty), rejected }
}

export interface PrimerPair {
  forward: Candidate
  reverse: Candidate
  productBp: number
  /** °C, the absolute difference between the two melting temperatures. */
  tmDiff: number
  /** The 3'-end complementarity between the two primers, bases. */
  pairDimer: number
  penalty: number
  warnings: string[]
}

export interface DesignRequest {
  template: string
  circular: boolean
  /** The stretch that must end up inside the product, 1-based inclusive. */
  targetFrom: number
  targetTo: number
  rules?: Partial<DesignRules>
  conditions?: Partial<TmConditions>
  /** How far outside the target a primer may sit. */
  flank?: number
  /** How many pairs to return. */
  take?: number
}

export interface DesignResult {
  pairs: PrimerPair[]
  rules: DesignRules
  /** Counts of what was thrown out on each side, for the "nothing fits" message. */
  rejected: Record<RejectReason, number>
  forwardCount: number
  reverseCount: number
  note?: string
}

/**
 * Design pairs that amplify the target. Candidates are taken from a flank on
 * each side, paired so that the product covers the whole target and falls in
 * the allowed size range, and ranked by the sum of the two penalties plus the
 * pair's own.
 *
 * The mispriming check runs only on the pairs that are about to be returned,
 * because searching a 10 kb plasmid for every one of a few thousand
 * candidates would take seconds for no gain.
 */
export function designPrimers(req: DesignRequest): DesignResult {
  const rules = { ...DESIGN_DEFAULTS, ...req.rules }
  const cond = { ...DEFAULT_TM_CONDITIONS, ...req.conditions }
  const seq = cleanSequence(req.template)
  const take = req.take ?? 5
  const flank = req.flank ?? 400
  const targetFrom = Math.max(1, Math.min(req.targetFrom, req.targetTo))
  const targetTo = Math.min(seq.length, Math.max(req.targetFrom, req.targetTo))
  if (!seq.length || targetTo < targetFrom) {
    const none = { pairs: [], rules, rejected: { tm: 0, gc: 0, polyX: 0, clamp: 0, self3: 0, ambiguous: 0 }, forwardCount: 0, reverseCount: 0 }
    // Two different situations, and the second one is easy to hit by typing a
    // number past the end of the sequence, so it says so plainly.
    return { ...none, note: seq.length ? 'That target range lies outside this template.' : 'No template to design from.' }
  }

  const fwd = candidates(seq, Math.max(1, targetFrom - flank), targetFrom, 1, rules, cond)
  const rev = candidates(seq, targetTo, Math.min(seq.length, targetTo + flank), -1, rules, cond)
  const rejected: Record<RejectReason, number> = {
    tm: fwd.rejected.tm + rev.rejected.tm,
    gc: fwd.rejected.gc + rev.rejected.gc,
    polyX: fwd.rejected.polyX + rev.rejected.polyX,
    clamp: fwd.rejected.clamp + rev.rejected.clamp,
    self3: fwd.rejected.self3 + rev.rejected.self3,
    ambiguous: fwd.rejected.ambiguous + rev.rejected.ambiguous,
  }

  const pairs: PrimerPair[] = []
  // Only the best few hundred on each side are paired: beyond that the
  // penalties are so much worse that no pair of them can win.
  for (const f of fwd.ok.slice(0, 300)) {
    const fEnd = f.at + f.length - 1
    if (fEnd > targetFrom) continue // the forward primer must not sit inside the target
    for (const r of rev.ok.slice(0, 300)) {
      const rEnd = r.at + r.length - 1
      if (r.at < targetTo) continue // nor the reverse one
      const productBp = rEnd - f.at + 1
      if (productBp < rules.productMin || productBp > rules.productMax) continue
      const tmDiff = Math.abs(f.tm - r.tm)
      if (tmDiff > rules.maxPairTmDiff) continue
      const dimer = pair3Prime(f.sequence, r.sequence)
      if (dimer > rules.maxSelf3) continue
      const ideal = (rules.productMin + rules.productMax) / 2
      const penalty =
        f.penalty +
        r.penalty +
        WEIGHTS.pairTmDiff * tmDiff +
        WEIGHTS.self3 * dimer +
        WEIGHTS.productSize * (Math.abs(productBp - ideal) / 100)
      pairs.push({ forward: f, reverse: r, productBp, tmDiff, pairDimer: dimer, penalty, warnings: [] })
    }
  }
  pairs.sort((a, b) => a.penalty - b.penalty)

  const best = pairs.slice(0, take * 3)
  for (const p of best) {
    for (const side of [p.forward, p.reverse]) {
      const sites = bindingSites(side.sequence, seq, req.circular, rules.misprimeMismatches)
      // The intended site is one of them, so anything beyond the first is a
      // second place this primer would prime.
      side.misprimes = Math.max(0, sites.length - 1)
    }
    const extra = p.forward.misprimes + p.reverse.misprimes
    if (extra) {
      p.penalty += WEIGHTS.misprime * extra
      p.warnings.push(
        `${extra} other binding site${extra === 1 ? '' : 's'} on this template within ${rules.misprimeMismatches} mismatch${rules.misprimeMismatches === 1 ? '' : 'es'}.`,
      )
    }
    if (p.pairDimer >= 3) p.warnings.push(`The two 3' ends pair over ${p.pairDimer} bases, so they may make primer dimer.`)
  }
  best.sort((a, b) => a.penalty - b.penalty)

  return {
    pairs: best.slice(0, take),
    rules,
    rejected,
    forwardCount: fwd.ok.length,
    reverseCount: rev.ok.length,
    note: best.length
      ? undefined
      : fwd.ok.length && rev.ok.length
        ? 'Candidates on both sides, but no pair fits the product size, the Tm difference or the dimer rule. Widening the product range usually fixes it.'
        : 'No candidate passed the hard rules on one side. The Tm window is the usual culprit; it is editable in Settings → Calculation rules.',
  }
}

/** A plain reading of why a pair is ranked where it is, shown under the table. */
/**
 * Why a pair scored the penalty it did, in words — each line is a way this
 * pair sits away from the ideal, not a rule it breaks (a pair that broke one
 * would not be here).
 */
export function penaltyReasons(p: PrimerPair, rules: DesignRules): string[] {
  const out: string[] = []
  for (const [name, c] of [
    ['Forward', p.forward],
    ['Reverse', p.reverse],
  ] as [string, Candidate][]) {
    const bits: string[] = []
    if (Math.abs(c.tm - rules.optTm) >= 0.5) bits.push(`Tm ${c.tm.toFixed(1)} °C against ${rules.optTm} °C wanted`)
    if (c.length !== rules.optLength) bits.push(`${c.length} bases against the ${rules.optLength} wanted`)
    if (Math.abs(c.gc - rules.optGc) >= 5) bits.push(`${c.gc.toFixed(0)} % GC against ${rules.optGc} % wanted`)
    if (c.self3) bits.push(`3' end folds back over ${c.self3} bases`)
    if (bits.length) out.push(`${name}: ${bits.join(', ')}.`)
  }
  if (p.tmDiff >= 0.5) out.push(`The two melting temperatures differ by ${p.tmDiff.toFixed(1)} °C.`)
  return out
}
