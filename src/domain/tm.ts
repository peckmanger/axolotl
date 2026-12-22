// Melting temperatures, done properly (V2.23.0).
//
// Three methods, because three different answers are useful:
//
//   wallace  Tm = 2(A+T) + 4(G+C). The rule of thumb from 1979. Honest only
//            for short oligos (up to about 14 bases) in 1 M salt, so it is
//            offered for comparison and flagged outside that range.
//   gc       Salt-adjusted, from the base composition alone:
//            Tm = 81.5 + 16.6·log10[Na+] + 0.41·%GC − 675/N.
//            What OligoCalc calls "salt adjusted"; useful as a sanity check.
//   nn       Nearest neighbour: SantaLucia's 1998 unified parameters for the
//            stacking of each pair of bases, with Owczarzy's 2004 correction
//            for monovalent salt and his 2008 one for Mg2+. This is the
//            method a supplier's calculator uses, and the one the app shows
//            everywhere by default.
//
// References, kept here so the numbers can be checked against the papers:
//   SantaLucia J (1998) PNAS 95:1460–1465           — ΔH, ΔS, initiation
//   Owczarzy R et al. (2004) Biochemistry 43:3537   — monovalent salt
//   Owczarzy R et al. (2008) Biochemistry 47:5336   — Mg2+ and dNTPs
//
// All of it works on one strand's sequence, 5'→3', A/C/G/T only. An ambiguous
// base has no defined Tm, so the answer is null rather than a guess.

import { cleanSequence, gcPercent, reverseComplement } from './enzymes'

export type TmMethod = 'nn' | 'gc' | 'wallace'

export const TM_METHODS: { id: TmMethod; label: string; hint: string }[] = [
  { id: 'nn', label: 'Nearest neighbour', hint: 'SantaLucia 1998 with the Owczarzy salt corrections — the default' },
  { id: 'gc', label: 'Salt adjusted (%GC)', hint: '81.5 + 16.6·log₁₀[Na⁺] + 0.41·%GC − 675/N' },
  { id: 'wallace', label: 'Wallace rule', hint: '2(A+T) + 4(G+C); only honest below about 14 bases' },
]

/** The reaction a primer sits in. Defaults are a standard PCR; Settings owns them. */
export interface TmConditions {
  /** Primer concentration, µM (each primer, not the pair). */
  primerUm: number
  /** Monovalent cations, mM: K+ and Na+ together. */
  monovalentMm: number
  /** Total Mg2+, mM. 0 turns the divalent correction off. */
  magnesiumMm: number
  /** Total dNTPs, mM. They chelate Mg2+ one for one, so free Mg2+ is lower. */
  dntpMm: number
}

export const DEFAULT_TM_CONDITIONS: TmConditions = {
  primerUm: 0.25,
  monovalentMm: 50,
  magnesiumMm: 1.5,
  dntpMm: 0.2,
}

// Unified nearest-neighbour parameters (SantaLucia 1998). Enthalpy in
// kcal/mol, entropy in cal/(mol·K), per stacked pair written 5'→3'.
const NN: Record<string, [number, number]> = {
  AA: [-7.9, -22.2],
  TT: [-7.9, -22.2],
  AT: [-7.2, -20.4],
  TA: [-7.2, -21.3],
  CA: [-8.5, -22.7],
  TG: [-8.5, -22.7],
  GT: [-8.4, -22.4],
  AC: [-8.4, -22.4],
  CT: [-7.8, -21.0],
  AG: [-7.8, -21.0],
  GA: [-8.2, -22.2],
  TC: [-8.2, -22.2],
  CG: [-10.6, -27.2],
  GC: [-9.8, -24.4],
  GG: [-8.0, -19.9],
  CC: [-8.0, -19.9],
}
/** Helix initiation, by which base pair sits at the end. */
const INIT_GC: [number, number] = [0.1, -2.8]
const INIT_AT: [number, number] = [2.3, 4.1]
/** Gas constant, cal/(mol·K). */
const R = 1.987
const KELVIN = 273.15

export interface Thermo {
  /** kcal/mol. */
  dh: number
  /** cal/(mol·K). */
  ds: number
  /** kcal/mol at 37 °C, the number papers quote. */
  dg37: number
}

/** ΔH and ΔS of a duplex from the nearest-neighbour table, or null for an ambiguous sequence. */
export function thermodynamics(sequence: string): Thermo | null {
  const seq = cleanSequence(sequence)
  if (seq.length < 2 || /[^ACGT]/.test(seq)) return null
  let dh = 0
  let ds = 0
  for (let i = 0; i < seq.length - 1; i++) {
    const pair = NN[seq.slice(i, i + 2)]
    if (!pair) return null
    dh += pair[0]
    ds += pair[1]
  }
  for (const end of [seq[0], seq[seq.length - 1]]) {
    const init = end === 'G' || end === 'C' ? INIT_GC : INIT_AT
    dh += init[0]
    ds += init[1]
  }
  return { dh, ds, dg37: dh - ((37 + KELVIN) * ds) / 1000 }
}

/** True when a sequence is its own reverse complement, which changes the concentration term. */
export const selfComplementary = (sequence: string): boolean => {
  const seq = cleanSequence(sequence)
  return seq.length > 0 && reverseComplement(seq) === seq
}

/**
 * Tm in 1 M Na+, where the nearest-neighbour parameters were measured.
 *
 *   Tm = ΔH / (ΔS + R·ln(CT/f)) − 273.15
 *
 * CT is the total strand concentration and f is 4 when the two strands are
 * different (a primer and its template, where one is in vast excess), 1 when
 * the oligo pairs with itself.
 */
export function tmUnitSalt(sequence: string, primerUm = DEFAULT_TM_CONDITIONS.primerUm): number | null {
  const t = thermodynamics(sequence)
  if (!t) return null
  const ct = Math.max(1e-12, primerUm * 1e-6)
  const f = selfComplementary(sequence) ? 1 : 4
  const tm = (t.dh * 1000) / (t.ds + R * Math.log(ct / f)) - KELVIN
  return Number.isFinite(tm) ? tm : null
}

/**
 * Owczarzy's monovalent correction (2004), on 1/Tm in kelvin:
 *
 *   1/Tm = 1/Tm(1 M) + (4.29·fGC − 3.95)·10⁻⁵·ln[Na⁺] + 9.40·10⁻⁶·(ln[Na⁺])²
 */
function saltCorrectedK(tm1mK: number, fgc: number, monM: number): number {
  const ln = Math.log(monM)
  return 1 / (1 / tm1mK + (4.29 * fgc - 3.95) * 1e-5 * ln + 9.4e-6 * ln * ln)
}

/**
 * Owczarzy's divalent correction (2008), on 1/Tm in kelvin. `nbp` is the
 * number of base pairs in the duplex.
 *
 *   1/Tm = 1/Tm(1 M) + a + b·ln[Mg] + fGC·(c + d·ln[Mg])
 *          + (e + f·ln[Mg] + g·(ln[Mg])²) / (2·(N − 1))
 *
 * Where magnesium and monovalent salt are comparable (the ratio below), a, d
 * and g are themselves functions of the monovalent concentration, which is
 * what the three corrections here are.
 */
function magnesiumCorrectedK(tm1mK: number, fgc: number, nbp: number, mgM: number, monM: number): number {
  const lnMg = Math.log(mgM)
  let a = 3.92e-5
  const b = -9.11e-6
  const c = 6.26e-5
  let d = 1.42e-5
  const e = -4.82e-4
  const f = 5.25e-4
  let g = 8.31e-5
  if (monM > 0) {
    const lnMon = Math.log(monM)
    a *= 0.843 - 0.352 * Math.sqrt(monM) * lnMon
    d *= 1.279 - 4.03e-3 * lnMon - 8.03e-3 * lnMon * lnMon
    g *= 0.486 - 0.258 * lnMon + 5.25e-3 * lnMon * lnMon * lnMon
  }
  const inv =
    1 / tm1mK + a + b * lnMg + fgc * (c + d * lnMg) + (e + f * lnMg + g * lnMg * lnMg) / (2 * Math.max(1, nbp - 1))
  return 1 / inv
}

export interface TmResult {
  method: TmMethod
  /** °C. */
  tm: number
  /** Which salt correction was applied, for the explanation under the number. */
  salt: 'monovalent' | 'magnesium' | 'none'
  /** Free Mg2+ after the dNTPs have taken their share, mM. */
  freeMgMm: number
  /** Warnings worth showing beside the number, e.g. a Wallace rule used too far. */
  notes: string[]
}

/**
 * The melting temperature by the chosen method.
 *
 * For the nearest-neighbour method the salt correction follows Owczarzy's
 * own rule: with no magnesium the monovalent equation is used; with
 * magnesium, the ratio √[Mg²⁺]/[monovalent] decides. Below 0.22 the
 * monovalent correction alone is right, above it the divalent one takes over
 * (and between 0.22 and 6 the divalent equation's coefficients are adjusted
 * for the monovalent salt that is also there).
 */
export function melting(sequence: string, method: TmMethod = 'nn', cond: Partial<TmConditions> = {}): TmResult | null {
  const c = { ...DEFAULT_TM_CONDITIONS, ...cond }
  const seq = cleanSequence(sequence)
  if (!seq.length || /[^ACGT]/.test(seq)) return null
  const n = seq.length
  const gc = gcPercent(seq)
  const fgc = gc / 100
  const monM = Math.max(0, c.monovalentMm) / 1000
  const freeMgMm = Math.max(0, c.magnesiumMm - Math.max(0, c.dntpMm))
  const mgM = freeMgMm / 1000
  const notes: string[] = []

  if (method === 'wallace') {
    const at = n - (seq.match(/[GC]/g)?.length ?? 0)
    const tm = 2 * at + 4 * (n - at)
    if (n > 14) notes.push('The Wallace rule is only honest up to about 14 bases; this one is longer.')
    return { method, tm, salt: 'none', freeMgMm, notes }
  }

  if (method === 'gc') {
    if (monM <= 0) return null
    const tm = 81.5 + 16.6 * Math.log10(monM) + 0.41 * gc - 675 / n
    if (n < 14) notes.push('Below about 14 bases this formula drifts; the nearest-neighbour answer is better.')
    return { method, tm, salt: 'monovalent', freeMgMm, notes }
  }

  const base = tmUnitSalt(seq, c.primerUm)
  if (base === null) return null
  const baseK = base + KELVIN
  if (monM <= 0 && mgM <= 0) return { method, tm: base, salt: 'none', freeMgMm, notes }
  if (c.magnesiumMm > 0 && freeMgMm <= 0)
    notes.push('The dNTPs take up all the magnesium; with none free the polymerase will not work, and the Tm below is the one without it.')
  const ratio = monM > 0 ? Math.sqrt(mgM) / monM : Infinity
  if (mgM <= 0 || ratio < 0.22) {
    const tm = saltCorrectedK(baseK, fgc, monM) - KELVIN
    return { method, tm, salt: 'monovalent', freeMgMm, notes }
  }
  const tm = magnesiumCorrectedK(baseK, fgc, n, mgM, ratio > 6 ? 0 : monM) - KELVIN
  return { method, tm, salt: 'magnesium', freeMgMm, notes }
}

/** Just the number, for the many places that only want one. */
export const tmOf = (sequence: string, method: TmMethod = 'nn', cond: Partial<TmConditions> = {}): number | null =>
  melting(sequence, method, cond)?.tm ?? null

/**
 * The annealing temperature for a pair of primers.
 *
 * Polymerases disagree about this on purpose: with Phusion and Q5 the
 * manufacturer's own calculator takes the lower primer Tm and adds 3 °C,
 * because their buffer raises the effective Tm; with Taq the convention is
 * 5 °C below. `offset` carries that difference, and the result is capped at
 * 72 °C, where extension takes over from annealing.
 */
export function annealingTemperature(tms: (number | null)[], offset: number): number | null {
  const both = tms.filter((t): t is number => t !== null && Number.isFinite(t))
  if (!both.length) return null
  return Math.min(72, Math.min(...both) + offset)
}

/** The annealing offset a polymerase wants: +3 °C for the proofreaders, −5 °C for Taq. */
export function annealOffset(polymeraseId: string): number {
  return /q5|phusion|pfu|kod|platinum/i.test(polymeraseId) ? 3 : -5
}
