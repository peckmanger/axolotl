// What the DNA tools in a protocol work out (V2.22.0): a PCR, a restriction
// digest and a Gibson assembly, each from the sequence the step points at.
//
// Three rules run through all of it.
//
//   1. Nothing is invented. A length comes from counting bases; a cut
//      position comes from the enzyme's own site and offsets; a mass comes
//      from 650 g/mol per base pair. Where the app does not hold the data —
//      which buffer two enzymes share, say — it says so instead of guessing.
//   2. The products are numbered once per protocol, so "Fragment 3" means the
//      same piece of DNA in the digest step, in the Gibson step and in the gel
//      lane plan. `dnaProducts` is that numbering.
//   3. Every tool suggests its controls. A digest suggests each enzyme alone
//      and an uncut sample; a PCR suggests a no-template control; a Gibson
//      suggests the vector with no insert. They go in by default and can be
//      taken out, because a control you have to remember is a control you
//      forget.

import { bpLabel, cleanSequence, cutsFor, fragments, type Cut, type Enzyme, type Fragment } from './enzymes'
import { DEFAULT_TM_CONDITIONS, annealOffset, annealingTemperature, tmOf, type TmConditions } from './tm'
import type { Module } from './modules'

/** Grams per mole of one base pair of double-stranded DNA, NEB's figure. */
export const G_PER_BP = 650

/** Picomoles of a double-stranded fragment: pmol = ng × 1000 / (bp × 650). */
export const pmolOf = (ng: number, bp: number): number => (bp > 0 ? (ng * 1000) / (bp * G_PER_BP) : 0)
/** The other way round: nanograms needed for a number of picomoles. */
export const ngFor = (pmol: number, bp: number): number => (pmol * bp * G_PER_BP) / 1000

// ------------------------------------------------------------------ products

export type ProductKind = 'pcr' | 'digest'

/** One piece of DNA a protocol makes, numbered across the whole protocol. */
export interface DnaProduct {
  /** Stable reference: the module that makes it, plus which of its products. */
  key: string
  moduleId: string
  kind: ProductKind
  /** "Fragment 3" — the number the #Fragment command would give it. */
  label: string
  number: number
  bp: number
  /** Where it came from, for the one-line description. */
  from: string
}

export const productKey = (moduleId: string, index: number) => `${moduleId}#${index}`

/**
 * Every fragment a protocol produces, numbered in the order the steps run.
 * A digest contributes the fragments ticked as "keep"; a PCR contributes its
 * product. This is what the Gibson step and the gel lane plan pick from.
 */
export function dnaProducts(modules: Module[], sized: (m: Module) => { bp: number; from: string }[]): DnaProduct[] {
  const out: DnaProduct[] = []
  let n = 0
  for (const m of modules) {
    if (m.type !== 'pcr' && m.type !== 'digest') continue
    sized(m).forEach((p, i) => {
      n++
      out.push({ key: productKey(m.id, i), moduleId: m.id, kind: m.type, label: `Fragment ${n}`, number: n, bp: p.bp, from: p.from })
    })
  }
  return out
}

// ------------------------------------------------------------------ PCR

export interface PcrInput {
  template: string
  circular: boolean
  forward: string
  reverse: string
  /** Extension speed and the annealing convention come from the polymerase. */
  polymeraseId: string
  secPerKb: number
  minExtendS: number
  conditions?: Partial<TmConditions>
}

export interface PcrPlan {
  forwardSites: number
  reverseSites: number
  /** 1-based, on the template. */
  from: number | null
  to: number | null
  productBp: number | null
  tmForward: number | null
  tmReverse: number | null
  annealC: number | null
  extendS: number
  warnings: string[]
}

/**
 * Where a pair of primers sits on a template and what it gives.
 *
 * A product only has a length when each primer binds exactly once in the
 * right orientation; two forward sites is not an amplicon, it is a warning.
 * On a circular template the product may run over the origin, which is why
 * the arithmetic is modular.
 */
export function pcrPlan(input: PcrInput): PcrPlan {
  const seq = cleanSequence(input.template)
  const f = cleanSequence(input.forward)
  const r = cleanSequence(input.reverse)
  const cond = { ...DEFAULT_TM_CONDITIONS, ...input.conditions }
  const tmForward = f ? tmOf(f, 'nn', cond) : null
  const tmReverse = r ? tmOf(r, 'nn', cond) : null
  const warnings: string[] = []
  const plan: PcrPlan = {
    forwardSites: 0,
    reverseSites: 0,
    from: null,
    to: null,
    productBp: null,
    tmForward,
    tmReverse,
    annealC: annealingTemperature([tmForward, tmReverse], annealOffset(input.polymeraseId)),
    extendS: input.minExtendS,
    warnings,
  }
  if (!seq || !f || !r) {
    if (!seq) warnings.push('No template chosen yet.')
    if (!f || !r) warnings.push('Both primers are needed before the product can be worked out.')
    return plan
  }
  const n = seq.length
  const hay = input.circular ? seq + seq.slice(0, Math.max(f.length, r.length)) : seq
  const sitesOf = (needle: string) => {
    const at: number[] = []
    for (let i = hay.indexOf(needle); i >= 0 && i < n; i = hay.indexOf(needle, i + 1)) at.push(i + 1)
    return at
  }
  const rcR = reverse(r)
  const fSites = sitesOf(f)
  const rSites = sitesOf(rcR)
  plan.forwardSites = fSites.length
  plan.reverseSites = rSites.length
  if (!fSites.length) warnings.push('The forward primer does not bind this template at all.')
  if (!rSites.length) warnings.push('The reverse primer does not bind this template at all.')
  if (fSites.length > 1) warnings.push(`The forward primer binds ${fSites.length} times, so there is no single product.`)
  if (rSites.length > 1) warnings.push(`The reverse primer binds ${rSites.length} times, so there is no single product.`)
  if (fSites.length === 1 && rSites.length === 1) {
    const from = fSites[0]
    const end = rSites[0] + r.length - 1
    const to = ((end - 1) % n) + 1
    const bp = ((to - from + n) % n) + 1
    plan.from = from
    plan.to = to
    plan.productBp = bp
    plan.extendS = Math.max(input.minExtendS, Math.round((bp / 1000) * input.secPerKb))
    if (!input.circular && end > n) warnings.push('The reverse primer runs off the end of this linear sequence.')
    if (bp > n) warnings.push('The product is longer than the template, which means the primers face the wrong way.')
  }
  if (tmForward !== null && tmReverse !== null && Math.abs(tmForward - tmReverse) > 5)
    warnings.push(`The two melting temperatures are ${Math.abs(tmForward - tmReverse).toFixed(1)} °C apart; one primer will be loose at the annealing temperature.`)
  return plan
}

/** The reverse complement, on clean bases only. */
function reverse(seq: string): string {
  const map: Record<string, string> = { A: 'T', T: 'A', G: 'C', C: 'G' }
  let out = ''
  for (let i = seq.length - 1; i >= 0; i--) out += map[seq[i]] ?? 'N'
  return out
}

export type PcrControl = 'no_template' | 'positive' | 'no_primer'

export const PCR_CONTROLS: { id: PcrControl; label: string; why: string; byDefault: boolean }[] = [
  { id: 'no_template', label: 'No-template control', why: 'Water instead of template: a band here means the mix or the primers are contaminated.', byDefault: true },
  { id: 'positive', label: 'Positive control', why: 'A template known to work, so a blank gel tells you about this template and not about the mix.', byDefault: true },
  { id: 'no_primer', label: 'No-primer control', why: 'Template with no primers: shows carry-over amplification. Rarely needed.', byDefault: false },
]

// ------------------------------------------------------------------ digest

export interface DigestRules {
  /** Micrograms of DNA in an analytical digest. */
  dnaUg: number
  /** How concentrated a miniprep usually is, ng/µL — only a starting point. */
  dnaNgPerUl: number
  reactionUl: number
  /** Units of enzyme per microgram. NEB advises 2–10; 10 is a comfortable default. */
  unitsPerUg: number
  /** Units per µL in the tube. */
  unitsPerUl: number
  bufferX: number
}

export const DIGEST_DEFAULTS: DigestRules = {
  dnaUg: 1,
  dnaNgPerUl: 200,
  reactionUl: 50,
  unitsPerUg: 10,
  unitsPerUl: 10,
  bufferX: 10,
}

export interface DigestInput {
  sequence: string
  circular: boolean
  enzymes: string[]
  /** Micrograms of DNA in the reaction. */
  dnaUg: number
  /** Concentration of the DNA you are cutting, ng/µL. */
  dnaNgPerUl: number
  reactionUl: number
  /** Units of enzyme per microgram of DNA. NEB's own advice is 2–10. */
  unitsPerUg: number
  /** How strong the tube is, units per µL. */
  unitsPerUl: number
  bufferX: number
  enzymes_: Enzyme[]
}

export interface MixRow {
  component: string
  volumeUl: number
  note?: string
}

export interface DigestPlan {
  cuts: Cut[]
  fragments: Fragment[]
  /** Fragments big enough to see on a gel, largest first, as sizes. */
  sizes: number[]
  mix: MixRow[]
  totalUl: number
  /** Enzyme volume as a share of the reaction; over 10 % the glycerol inhibits. */
  enzymeShare: number
  warnings: string[]
  /** Which enzymes were asked for but cut nowhere. */
  silent: string[]
}

/**
 * A digest: where the enzymes cut, what that leaves, and the reaction to set up.
 *
 * The volumes follow the supplier's arithmetic rather than a recipe card:
 * units from units-per-microgram, buffer from the reaction volume and the
 * buffer's strength, DNA from its concentration, and water for the rest. The
 * one constraint worth enforcing is the glycerol one — enzymes are stored in
 * 50 % glycerol, and above 5 % in the reaction they start cutting loosely, so
 * the enzyme must stay under a tenth of the volume.
 */
export function digestPlan(input: DigestInput): DigestPlan {
  const seq = cleanSequence(input.sequence)
  const cuts = seq ? cutsFor(seq, input.enzymes, input.circular, input.enzymes_) : []
  const frags = seq ? fragments(seq, cuts, input.circular) : []
  const warnings: string[] = []
  const silent = input.enzymes.filter((e) => !cuts.some((c) => c.enzyme.toLowerCase() === e.toLowerCase()))

  const units = Math.max(0, input.dnaUg) * Math.max(0, input.unitsPerUg)
  const enzymeUl = input.unitsPerUl > 0 ? units / input.unitsPerUl : 0
  const perEnzymeUl = input.enzymes.length ? enzymeUl : 0
  const dnaUl = input.dnaNgPerUl > 0 ? (input.dnaUg * 1000) / input.dnaNgPerUl : 0
  const bufferUl = input.bufferX > 0 ? input.reactionUl / input.bufferX : 0
  const enzymeTotal = perEnzymeUl * input.enzymes.length
  const waterUl = input.reactionUl - dnaUl - bufferUl - enzymeTotal

  const mix: MixRow[] = [
    { component: 'Nuclease-free water', volumeUl: waterUl },
    {
      component: `${input.bufferX}× buffer`,
      volumeUl: bufferUl,
      note: input.enzymes.length > 1 ? 'Check the supplier which buffer suits these enzymes together.' : 'Check the supplier which buffer this enzyme wants.',
    },
    { component: `DNA (${input.dnaUg} µg at ${input.dnaNgPerUl} ng/µL)`, volumeUl: dnaUl },
    ...input.enzymes.map((e) => ({ component: e, volumeUl: perEnzymeUl, note: `${units.toFixed(0)} units at ${input.unitsPerUl} U/µL` })),
  ]
  const enzymeShare = input.reactionUl > 0 ? enzymeTotal / input.reactionUl : 0
  if (waterUl < 0)
    warnings.push(`The components already come to ${(input.reactionUl - waterUl).toFixed(1)} µL, more than the ${input.reactionUl} µL reaction. Use a bigger reaction, or more concentrated DNA.`)
  if (enzymeShare > 0.1)
    warnings.push(`The enzyme is ${(enzymeShare * 100).toFixed(0)} % of the reaction. Over 10 % the glycerol it comes in makes enzymes cut loosely (star activity): use fewer units, or a larger reaction.`)
  if (input.enzymes.length > 1)
    warnings.push('Two or more enzymes in one tube: Axolotl does not hold the suppliers’ buffer-activity tables, so check their double-digest finder before you set this up.')
  if (silent.length) warnings.push(`${silent.join(', ')} ${silent.length === 1 ? 'does' : 'do'} not cut this sequence.`)
  if (seq && !cuts.length && input.enzymes.length) warnings.push('No cut sites at all: the sequence would come out of the tube as it went in.')

  return {
    cuts,
    fragments: frags,
    sizes: frags.map((f) => f.bp).sort((a, b) => b - a),
    mix,
    totalUl: input.reactionUl,
    enzymeShare,
    warnings,
    silent,
  }
}

/** The control reactions a digest suggests: each enzyme alone, and one with no enzyme at all. */
export function digestControls(enzymes: string[]): { label: string; why: string }[] {
  const out: { label: string; why: string }[] = []
  if (enzymes.length > 1)
    for (const e of enzymes)
      out.push({ label: `${e} alone`, why: 'Shows that this enzyme cut, so a partial double digest can be read rather than guessed at.' })
  out.push({ label: 'No-enzyme control (uncut)', why: 'The same DNA with water instead of enzyme: the lane you compare everything against.' })
  return out
}

/** A fragment's reference, stable while the cut list does not change. */
export const fragmentKey = (f: Fragment) => `${f.from}-${f.to}`

/** "4.1 kb (EcoRI → HindIII)" — how a fragment reads in a list. */
export const fragmentLabel = (f: Fragment): string =>
  `${bpLabel(f.bp)} (${f.cutAt ?? 'end'} → ${f.cutTo ?? 'end'})`

// ------------------------------------------------------------------ Gibson

export interface GibsonPiece {
  key: string
  label: string
  bp: number
  /** How concentrated that tube is, ng/µL. */
  ngPerUl: number
  role: 'vector' | 'insert'
}

export interface GibsonVolumeRow extends GibsonPiece {
  pmol: number
  ng: number
  ul: number
}

export interface GibsonPlan {
  rows: GibsonVolumeRow[]
  /** Total picomoles of DNA in the reaction. */
  totalPmol: number
  dnaUl: number
  masterMixUl: number
  waterUl: number
  reactionUl: number
  /** 50 °C incubation, minutes: 15 for two or three pieces, 60 from four up. */
  incubationMinutes: number
  /** The recommended total for this many pieces, pmol. */
  recommended: [number, number]
  warnings: string[]
  controls: { label: string; why: string }[]
}

export interface GibsonInput {
  pieces: GibsonPiece[]
  reactionUl: number
  /** Picomoles of vector to use. NEB's worked examples use 0.05 pmol. */
  vectorPmol: number
  /** Molar excess of each insert over the vector. */
  insertRatio: number
  /** The master mix is twice-strength, so it is half the reaction. */
  masterMixX: number
}

export const GIBSON_DEFAULTS = {
  reactionUl: 20,
  vectorPmol: 0.05,
  insertRatio: 2,
  masterMixX: 2,
  /** Overlap between neighbouring fragments, bases. */
  overlapMin: 15,
  overlapMax: 25,
}

/**
 * A Gibson assembly: how much of each piece, and how long at 50 °C.
 *
 * The chemistry sets the shape of this. The exonuclease chews back 5' ends,
 * the pieces anneal through their overlaps, and the polymerase and ligase
 * close the gaps — so what matters is the number of molecules of each piece,
 * not their mass. Hence picomoles: the vector is set at a fixed small number
 * of picomoles and each insert goes in at a molar excess of it, which for a
 * long insert means more nanograms and for a short one means fewer.
 *
 * The two published limits are kept as checks rather than hidden: 0.02–0.5
 * pmol total for two or three pieces, 0.2–1.0 pmol for four to six, and the
 * DNA may not be more than half the reaction volume (the master mix is the
 * other half).
 */
export function gibsonPlan(input: GibsonInput): GibsonPlan {
  const vector = input.pieces.find((p) => p.role === 'vector')
  const inserts = input.pieces.filter((p) => p.role === 'insert')
  const count = input.pieces.length
  const warnings: string[] = []
  const rows: GibsonVolumeRow[] = input.pieces.map((p) => {
    const pmol = p.role === 'vector' ? input.vectorPmol : input.vectorPmol * input.insertRatio
    const ng = ngFor(pmol, p.bp)
    const ul = p.ngPerUl > 0 ? ng / p.ngPerUl : 0
    return { ...p, pmol, ng, ul }
  })
  const totalPmol = rows.reduce((s, r) => s + r.pmol, 0)
  const dnaUl = rows.reduce((s, r) => s + r.ul, 0)
  const masterMixUl = input.reactionUl / input.masterMixX
  const waterUl = input.reactionUl - masterMixUl - dnaUl
  const recommended: [number, number] = count >= 4 ? [0.2, 1.0] : [0.02, 0.5]
  const incubationMinutes = count >= 4 ? 60 : 15

  if (!vector) warnings.push('No vector chosen: one piece has to be the backbone, or there is nothing for the inserts to go into.')
  if (!inserts.length) warnings.push('No insert chosen yet.')
  if (count > 6) warnings.push('More than six pieces in one go rarely works; assemble in two rounds instead.')
  if (totalPmol < recommended[0] || totalPmol > recommended[1])
    warnings.push(
      `Total DNA is ${totalPmol.toFixed(2)} pmol; for ${count} piece${count === 1 ? '' : 's'} the recommended range is ${recommended[0]}–${recommended[1]} pmol.`,
    )
  if (waterUl < 0)
    warnings.push(
      `The DNA alone comes to ${dnaUl.toFixed(1)} µL, which leaves no room for the ${masterMixUl.toFixed(1)} µL of master mix. Concentrate the pieces, or scale the reaction up.`,
    )
  for (const r of rows) if (r.ngPerUl > 0 && r.ul < 0.5 && r.ul > 0) warnings.push(`${r.label}: ${r.ul.toFixed(2)} µL is below what a pipette measures honestly. Dilute it, or make a pre-mix.`)
  for (const r of rows) if (r.ngPerUl <= 0) warnings.push(`${r.label}: no concentration given, so its volume cannot be worked out.`)

  return {
    rows,
    totalPmol,
    dnaUl,
    masterMixUl,
    waterUl,
    reactionUl: input.reactionUl,
    incubationMinutes,
    recommended,
    warnings,
    controls: [
      { label: 'Vector only, no insert', why: 'The background: colonies here are vector that closed on itself, and they tell you what the plate means.' },
      ...(count >= 4 ? [{ label: 'Assembly without the hardest piece', why: 'With four or more pieces, leaving one out shows which junction failed.' }] : []),
    ],
  }
}

/** Whether neighbouring pieces have an overlap in the agreed range, as far as the lengths can say. */
export function overlapAdvice(overlap: number, min = GIBSON_DEFAULTS.overlapMin, max = GIBSON_DEFAULTS.overlapMax): string | null {
  if (!overlap) return null
  if (overlap < min) return `A ${overlap} base overlap is short; ${min}–${max} bases anneal reliably.`
  if (overlap > max + 15) return `A ${overlap} base overlap is longer than it needs to be; ${min}–${max} is plenty, and long overlaps cost more to synthesise.`
  return null
}
