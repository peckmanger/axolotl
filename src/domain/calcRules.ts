import { useSyncExternalStore } from 'react'
import { DEFAULT_TM_CONDITIONS, type TmConditions } from './tm'
import { DESIGN_DEFAULTS, type DesignRules } from './primerDesign'
import { GEL_DEFAULTS, type GelRules } from './gelPlan'
import { DIGEST_DEFAULTS, GIBSON_DEFAULTS, type DigestRules } from './dnaPlans'

// Calculation rules (V2.23.0): every number the DNA tools and the gel planner
// use, in one place, with the maths written out in words beside it.
//
// Paul's standing rule is that an automatic behaviour ships with the setting
// that governs it. So nothing in tm.ts, primerDesign.ts, dnaPlans.ts or
// gelPlan.ts carries a hard-coded condition: they take their numbers from
// here, the defaults are the published ones, and Settings → Calculation rules
// shows the formula next to the box.
//
// Kept on this device, like the polymerases and the ladders: it is how this
// bench works, not lab data.

export type { DigestRules }
export { DIGEST_DEFAULTS }

export interface GibsonRules {
  reactionUl: number
  vectorPmol: number
  insertRatio: number
  masterMixX: number
  overlapMin: number
  overlapMax: number
}

export const GIBSON_RULES: GibsonRules = { ...GIBSON_DEFAULTS }

export interface CalcRules {
  tm: TmConditions
  design: DesignRules
  digest: DigestRules
  gibson: GibsonRules
  gel: GelRules
}

export const CALC_DEFAULTS: CalcRules = {
  tm: DEFAULT_TM_CONDITIONS,
  design: DESIGN_DEFAULTS,
  digest: DIGEST_DEFAULTS,
  gibson: GIBSON_RULES,
  gel: GEL_DEFAULTS,
}

export type RuleGroup = keyof CalcRules

/** One editable number: where it lives, what it is called, and what it does. */
export interface RuleField {
  group: RuleGroup
  key: string
  label: string
  unit?: string
  hint?: string
  min?: number
  max?: number
  step?: number
}

/** A group of numbers, with the maths it feeds written out and its source. */
export interface RuleSection {
  group: RuleGroup
  title: string
  /** The formula or rule in plain words, line by line. */
  maths: string[]
  reference: string
  fields: RuleField[]
}

const f = (group: RuleGroup, key: string, label: string, unit?: string, hint?: string, step = 1): RuleField => ({ group, key, label, unit, hint, step })

export const RULE_SECTIONS: RuleSection[] = [
  {
    group: 'tm',
    title: 'Melting temperature',
    maths: [
      'Tm = ΔH / (ΔS + R·ln(C/4)) − 273.15, with ΔH and ΔS added up over each neighbouring pair of bases.',
      'C is the primer concentration; the 4 is there because the primer is in vast excess over the template.',
      'The salt correction moves 1/Tm: monovalent by (4.29·fGC − 3.95)·10⁻⁵·ln[Na⁺] + 9.40·10⁻⁶·(ln[Na⁺])², magnesium by the 2008 equation.',
      'dNTPs bind magnesium one for one, so free Mg²⁺ = total Mg²⁺ − dNTPs.',
    ],
    reference: 'SantaLucia 1998 (PNAS 95:1460); Owczarzy 2004 (Biochemistry 43:3537) and 2008 (47:5336)',
    fields: [
      f('tm', 'primerUm', 'Primer concentration', 'µM', 'Each primer in the reaction', 0.05),
      f('tm', 'monovalentMm', 'Monovalent cations', 'mM', 'K⁺ and Na⁺ together, from the buffer', 5),
      f('tm', 'magnesiumMm', 'Magnesium', 'mM', 'Total Mg²⁺, before the dNTPs take their share', 0.1),
      f('tm', 'dntpMm', 'dNTPs', 'mM', 'Total of all four', 0.05),
    ],
  },
  {
    group: 'design',
    title: 'Primer design',
    maths: [
      'Candidates are every allowed length at every allowed start, on both sides of the target.',
      'A candidate is thrown out when it breaks a hard rule; the rest are scored against the optimum, parameter by parameter, as Primer3 does.',
      'A pair carries its own penalties: the melting-temperature difference, the product size, and how far the two 3′ ends pair with each other.',
      'Each returned primer is then searched for across the whole template, mismatches allowed, and a second site is a warning.',
    ],
    reference: 'Primer3 default parameters (Untergasser 2012, Nucleic Acids Res 40:e115)',
    fields: [
      f('design', 'minLength', 'Length, shortest', 'bases'),
      f('design', 'optLength', 'Length, ideal', 'bases'),
      f('design', 'maxLength', 'Length, longest', 'bases'),
      f('design', 'minTm', 'Tm, lowest', '°C'),
      f('design', 'optTm', 'Tm, ideal', '°C'),
      f('design', 'maxTm', 'Tm, highest', '°C'),
      f('design', 'minGc', 'GC, lowest', '%'),
      f('design', 'optGc', 'GC, ideal', '%'),
      f('design', 'maxGc', 'GC, highest', '%'),
      f('design', 'maxPolyX', 'Longest run of one base', 'bases', 'GGGGG and friends'),
      f('design', 'gcClamp', 'G or C in the last five, fewest', 'bases', 'The GC clamp that holds the 3′ end down'),
      f('design', 'maxGcClamp', 'G or C in the last five, most', 'bases', 'Too many and the 3′ end sticks anywhere'),
      f('design', 'maxPairTmDiff', 'Tm difference in a pair', '°C'),
      f('design', 'maxSelf3', "3′ self-complementarity", 'bases'),
      f('design', 'misprimeMismatches', 'Mismatches allowed when hunting other sites', 'bases'),
      f('design', 'productMin', 'Product, shortest', 'bp', undefined, 50),
      f('design', 'productMax', 'Product, longest', 'bp', undefined, 50),
    ],
  },
  {
    group: 'digest',
    title: 'Restriction digest',
    maths: [
      'Units = DNA (µg) × units per µg; enzyme volume = units ÷ units per µL.',
      'Buffer = reaction ÷ the buffer’s strength; DNA volume = µg × 1000 ÷ ng/µL; water makes up the rest.',
      'The enzyme must stay under a tenth of the reaction: it is supplied in 50 % glycerol, and over 5 % glycerol enzymes cut loosely (star activity).',
    ],
    reference: 'NEB’s digest guidance; glycerol limit from the same',
    fields: [
      f('digest', 'dnaUg', 'DNA in the reaction', 'µg', undefined, 0.1),
      f('digest', 'dnaNgPerUl', 'DNA concentration', 'ng/µL', 'What a miniprep usually gives', 10),
      f('digest', 'reactionUl', 'Reaction volume', 'µL', undefined, 5),
      f('digest', 'unitsPerUg', 'Units per µg of DNA', 'U'),
      f('digest', 'unitsPerUl', 'Enzyme strength', 'U/µL'),
      f('digest', 'bufferX', 'Buffer strength', '×'),
    ],
  },
  {
    group: 'gibson',
    title: 'Gibson assembly',
    maths: [
      'pmol = ng × 1000 ÷ (bp × 650): one base pair of double-stranded DNA weighs about 650 g/mol.',
      'The vector goes in at a fixed number of picomoles and each insert at a molar excess of it, because what matters is the number of molecules, not the mass.',
      'Two or three pieces: 0.02–0.5 pmol in total, 15 min at 50 °C. Four to six: 0.2–1.0 pmol, 60 min.',
      'The master mix is twice-strength, so it is half the reaction and the DNA must fit in the other half.',
    ],
    reference: 'NEB Gibson Assembly / NEBuilder HiFi protocol',
    fields: [
      f('gibson', 'reactionUl', 'Reaction volume', 'µL', undefined, 5),
      f('gibson', 'vectorPmol', 'Vector', 'pmol', undefined, 0.01),
      f('gibson', 'insertRatio', 'Insert : vector', '×', 'Molar excess of each insert', 0.5),
      f('gibson', 'masterMixX', 'Master mix strength', '×'),
      f('gibson', 'overlapMin', 'Overlap, shortest', 'bases'),
      f('gibson', 'overlapMax', 'Overlap, longest', 'bases'),
    ],
  },
  {
    group: 'gel',
    title: 'Gels',
    maths: [
      'Percentage: the lowest one whose resolving range covers every expected size (0.5 % for 1–30 kb, up to 3 % for under 1 kb).',
      'Band position: migration is close to linear in log(size) over that range, which is how a gel is read against a ladder.',
      'Run time: speed (cm/h) = k × (V/cm) ÷ percent, and the gel runs until the front has gone the distance below.',
      'k depends on the buffer and the tank. Calibrate it from one real gel in Settings and every estimate afterwards is yours, not a textbook’s.',
      'An uncut plasmid is not linear: the supercoiled form runs ahead of its length and the nicked open circle behind it, so the no-enzyme lane shows three bands: supercoiled, linear and open circle.',
      'Where those two run depends on the plasmid: factor × (length ÷ 3 kb) to the power below. The order and the trend are published (large supercoiled plasmids lose their lead over linear DNA); the numbers themselves are estimates, so correct them from a gel of your own.',
    ],
    reference: 'Resolving ranges from standard agarose tables; k calibrated per bench. Uncut plasmids: Mickel, Arena & Bauer 1977, Nucleic Acids Res 4:1465; Johnson & Grossman 1977, Biochemistry 16:4217',
    fields: [
      f('gel', 'voltsPerCm', 'Field strength', 'V/cm', '5 V/cm is the usual compromise', 0.5),
      f('gel', 'tankCm', 'Electrode spacing', 'cm', 'What the dial’s voltage is divided by', 1),
      f('gel', 'runCm', 'Run the front this far', 'cm', undefined, 0.5),
      f('gel', 'k', 'Mobility constant k', 'cm·%/(V/cm)/h', 'Calibrate from a real gel', 0.1),
      f('gel', 'supercoiledFactor', 'Supercoiled plasmid runs as', '× its length', 'At 3 kb. It is compact and runs ahead of linear DNA', 0.05),
      f('gel', 'openCircleFactor', 'Open circle runs as', '× its length', 'At 3 kb. The nicked form in the same prep drags behind linear DNA', 0.1),
      f('gel', 'uncutSizeShift', 'Both grow with plasmid size', 'power', '0 keeps them the same at every size', 0.05),
    ],
  },
]

const KEY = 'axolotl:calc-rules'
const listeners = new Set<() => void>()
let cache: CalcRules | null = null

function storage(): globalThis.Storage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage
  } catch {
    return null
  }
}

/** Saved numbers over the defaults, group by group; anything unreadable falls back. */
function read(): CalcRules {
  if (cache) return cache
  let saved: Partial<Record<RuleGroup, Record<string, unknown>>> = {}
  try {
    const raw = storage()?.getItem(KEY)
    const parsed = raw ? (JSON.parse(raw) as unknown) : {}
    if (parsed && typeof parsed === 'object') saved = parsed as typeof saved
  } catch {
    saved = {}
  }
  const merge = <T extends object>(base: T, over: Record<string, unknown> | undefined): T => {
    if (!over) return base
    const out = { ...base } as Record<string, unknown>
    for (const [k, v] of Object.entries(over)) if (k in base && typeof v === 'number' && Number.isFinite(v)) out[k] = v
    return out as T
  }
  const merged: CalcRules = {
    tm: merge(CALC_DEFAULTS.tm, saved.tm),
    design: merge(CALC_DEFAULTS.design, saved.design),
    digest: merge(CALC_DEFAULTS.digest, saved.digest),
    gibson: merge(CALC_DEFAULTS.gibson, saved.gibson),
    gel: merge(CALC_DEFAULTS.gel, saved.gel),
  }
  cache = merged
  return merged
}

function write(rules: CalcRules) {
  cache = rules
  try {
    storage()?.setItem(KEY, JSON.stringify(rules))
  } catch {
    // private window or full storage: the numbers still hold for this session
  }
  for (const fn of listeners) fn()
}

export const calcRules = (): CalcRules => read()

/** Changes one number. A blank or impossible value puts the default back. */
export function setRule(group: RuleGroup, key: string, value: number | null) {
  const rules = read()
  const base = CALC_DEFAULTS[group] as unknown as Record<string, number>
  if (!(key in base)) return
  const next = { ...(rules[group] as unknown as Record<string, number>) }
  next[key] = value !== null && Number.isFinite(value) ? value : base[key]
  write({ ...rules, [group]: next } as CalcRules)
}

/** Puts one group back to the published defaults. */
export function resetRules(group: RuleGroup) {
  write({ ...read(), [group]: CALC_DEFAULTS[group] } as CalcRules)
}

/** True when a group has been changed from the defaults, so Settings can say so. */
export const isChanged = (group: RuleGroup): boolean => JSON.stringify(read()[group]) !== JSON.stringify(CALC_DEFAULTS[group])

/** Forgets the cache: only the tests need this. */
export function clearRuleCache() {
  cache = null
}

export function useCalcRules(): CalcRules {
  return useSyncExternalStore(
    (fn) => {
      listeners.add(fn)
      return () => listeners.delete(fn)
    },
    () => read(),
    () => CALC_DEFAULTS,
  )
}
