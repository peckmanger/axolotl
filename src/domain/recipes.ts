import type { Values } from '../calc/types'
import type { Reagent } from './reagents'

// The recipe book (V2.26.0): the media, buffers and solutions you make
// yourself, as records rather than as a line in somebody's notebook.
//
// A recipe is a list of components and a volume it is written for. Two kinds
// of component, because that is how a recipe is actually written:
//
//   from a stock   "Hypoxanthine, 50 mM stock, 0.2 mM final" → a volume
//   weighed out    "NaCl, 5 g" or "agarose, 1 %"             → an amount
//
// Everything scales: ask for 250 mL of a recipe written for 500 and every
// number halves. The same components feed the Medium / buffer calculator, so
// the recipe is the input and the calculator does the arithmetic rather than
// the two holding separate copies of the same numbers.
//
// What a recipe knows about itself — how long it keeps, how long it takes to
// make, whether it must be filtered — is what Prep-ahead (V2.27.0) reads to
// work out what has to be made before next week's experiments.

export type RecipeKind = 'medium' | 'buffer' | 'solution' | 'gel' | 'other'

export const RECIPE_KINDS: { id: RecipeKind; label: string }[] = [
  { id: 'medium', label: 'Medium' },
  { id: 'buffer', label: 'Buffer' },
  { id: 'solution', label: 'Solution / stock' },
  { id: 'gel', label: 'Gel' },
  { id: 'other', label: 'Other' },
]

export type VolumeUnit = 'L' | 'mL' | 'µL'
export const VOLUME_UNITS: VolumeUnit[] = ['L', 'mL', 'µL']
/** Litres in one of them, for scaling and for the calculator. */
export const UNIT_LITRES: Record<VolumeUnit, number> = { L: 1, mL: 1e-3, 'µL': 1e-6 }
/** What the calculator calls the same unit. */
export const CALC_UNIT: Record<VolumeUnit, string> = { L: 'l', mL: 'ml', 'µL': 'ul' }

export interface RecipeComponent {
  id: string
  name: string
  /** A stock's strength, e.g. 50 for a 50 mM stock. Null when the component is weighed out. */
  stock: number | null
  /** What it must come to in the finished recipe. */
  final: number | null
  /** The unit both of those are written in: mM, %, mg/mL, ×. */
  unit: string | null
  /** Weighed or measured straight in: how much, for the recipe's own volume. */
  amount: number | null
  /** The unit of that amount: g, mg, mL. */
  amountUnit: string | null
  /** The reagent on your shelf this component is, so a lot can be recorded and an expiry noticed. */
  reagentId: string | null
  note: string | null
}

export interface Recipe {
  id: string
  name: string
  kind: RecipeKind
  tags: string[]
  /** The volume the recipe is written for. */
  volume: number
  volume_unit: VolumeUnit
  components: RecipeComponent[]
  diluent: string | null
  ph: string | null
  /** Filtered, autoclaved, or neither. */
  sterilise: string | null
  storage: string | null
  /** How long it keeps once made. Prep-ahead will not have you make it earlier than this. */
  shelf_life_days: number | null
  /** Roughly how long it takes to make, in minutes. */
  prep_minutes: number | null
  /** The method, in the same Markdown subset as a note. */
  steps: string | null
  source: string | null
  notes: string | null
  deleted_at?: string | null
}

const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : null)
const numOrNull = (v: unknown) => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? null : Number(v))
const intOrNull = (v: unknown) => {
  const n = numOrNull(v)
  return n === null ? null : Math.round(n)
}
const newId = () => crypto.randomUUID()

export function toComponent(d: Record<string, unknown>): RecipeComponent {
  return {
    id: typeof d.id === 'string' && d.id ? d.id : newId(),
    name: String(d.name ?? ''),
    stock: numOrNull(d.stock),
    final: numOrNull(d.final),
    unit: str(d.unit),
    amount: numOrNull(d.amount),
    amountUnit: str(d.amountUnit ?? d.amount_unit),
    reagentId: str(d.reagentId ?? d.reagent_id),
    note: str(d.note),
  }
}

export function toRecipe(d: Record<string, unknown>): Recipe {
  const volume = numOrNull(d.volume)
  const unit = VOLUME_UNITS.find((u) => u === d.volume_unit) ?? 'mL'
  return {
    id: String(d.id),
    name: String(d.name ?? ''),
    kind: RECIPE_KINDS.some((k) => k.id === d.kind) ? (d.kind as RecipeKind) : 'other',
    tags: Array.isArray(d.tags) ? d.tags.filter((t): t is string => typeof t === 'string' && !!t.trim()).map((t) => t.trim()) : [],
    volume: volume && volume > 0 ? volume : 500,
    volume_unit: unit,
    components: Array.isArray(d.components) ? d.components.map((c) => toComponent((c ?? {}) as Record<string, unknown>)) : [],
    diluent: str(d.diluent),
    ph: str(d.ph),
    sterilise: str(d.sterilise),
    storage: str(d.storage),
    shelf_life_days: intOrNull(d.shelf_life_days),
    prep_minutes: intOrNull(d.prep_minutes),
    steps: str(d.steps),
    source: str(d.source),
    notes: str(d.notes),
    deleted_at: str(d.deleted_at),
  }
}

export const recipeRow = (r: Recipe) => ({ ...r, tags: r.tags.filter(Boolean), deleted_at: r.deleted_at ?? null })

export function newRecipe(name: string, fields: Partial<Recipe> = {}): Recipe {
  return {
    id: newId(),
    name: name.trim(),
    kind: 'medium',
    tags: [],
    volume: 500,
    volume_unit: 'mL',
    components: [],
    diluent: 'Water',
    ph: null,
    sterilise: null,
    storage: null,
    shelf_life_days: null,
    prep_minutes: null,
    steps: null,
    source: null,
    notes: null,
    ...fields,
  }
}

export function newComponent(fields: Partial<RecipeComponent> = {}): RecipeComponent {
  return { id: newId(), name: '', stock: null, final: null, unit: null, amount: null, amountUnit: null, reagentId: null, note: null, ...fields }
}

/** A component made up from a stock solution, rather than weighed out. */
export const fromStock = (c: RecipeComponent) => c.stock !== null && c.stock > 0 && c.final !== null && c.final > 0

// ------------------------------------------------------------------ scaling

export interface ScaledComponent {
  component: RecipeComponent
  /** How much of this component the batch needs, as it should be read. */
  amount: string
  /** The volume in litres, when the component is a stock; used for the make-up volume. */
  litres: number | null
  /** "50 mM → 0.2 mM (1:250)" or "5 g per 500 mL". */
  detail: string
}

export interface ScaledRecipe {
  volume: number
  unit: VolumeUnit
  /** How many times the written recipe this batch is. */
  factor: number
  components: ScaledComponent[]
  /** What to make it up to volume with, when every component is a stock. */
  makeUp: string | null
  /** A component asks for more volume than the batch holds. */
  problem: string | null
}

const round = (n: number) => {
  if (!Number.isFinite(n)) return '0'
  const abs = Math.abs(n)
  const digits = abs >= 100 ? 0 : abs >= 10 ? 1 : abs >= 1 ? 2 : abs >= 0.1 ? 3 : 4
  return Number(n.toFixed(digits)).toString()
}

/** A volume in litres written in the unit that suits it. */
export function volumeText(litres: number): string {
  if (litres >= 1) return `${round(litres)} L`
  if (litres >= 1e-3) return `${round(litres * 1e3)} mL`
  return `${round(litres * 1e6)} µL`
}

/**
 * The recipe at a volume of your choosing. Every component scales by the same
 * factor: a stock by its dilution (final ÷ stock × volume), a weighed
 * component by the ratio of the volumes.
 */
export function scaleRecipe(recipe: Recipe, volume = recipe.volume, unit: VolumeUnit = recipe.volume_unit): ScaledRecipe {
  const wantLitres = volume * UNIT_LITRES[unit]
  const baseLitres = recipe.volume * UNIT_LITRES[recipe.volume_unit]
  const factor = baseLitres > 0 ? wantLitres / baseLitres : 1
  let stockLitres = 0
  const components: ScaledComponent[] = recipe.components.map((c) => {
    if (fromStock(c)) {
      const litres = (c.final! / c.stock!) * wantLitres
      stockLitres += litres
      return {
        component: c,
        amount: volumeText(litres),
        litres,
        detail: `${round(c.stock!)} ${c.unit ?? ''} → ${round(c.final!)} ${c.unit ?? ''} (1:${round(c.stock! / c.final!)})`.replace(/\s+/g, ' ').trim(),
      }
    }
    const amount = c.amount === null ? null : c.amount * factor
    return {
      component: c,
      amount: amount === null ? '—' : `${round(amount)} ${c.amountUnit ?? ''}`.trim(),
      litres: null,
      detail: c.amount === null ? '' : `${round(c.amount)} ${c.amountUnit ?? ''} per ${round(recipe.volume)} ${recipe.volume_unit}`.trim(),
    }
  })
  const left = wantLitres - stockLitres
  return {
    volume,
    unit,
    factor,
    components,
    // The make-up volume is the batch minus the stocks: a powder adds no
    // volume worth counting at this scale.
    makeUp: components.length ? `${volumeText(Math.max(left, 0))}${recipe.diluent ? ` ${recipe.diluent}` : ''}` : null,
    problem: left < -1e-12 ? `The stocks come to ${volumeText(stockLitres)}, more than the ${volumeText(wantLitres)} you asked for. Use stronger stocks or a bigger batch.` : null,
  }
}

/**
 * The recipe as the Medium / buffer calculator's inputs, so "Open in the
 * calculator" starts where the recipe leaves off. Weighed components are left
 * out: that calculator only knows about stocks.
 */
export function calculatorInputs(recipe: Recipe, volume = recipe.volume, unit: VolumeUnit = recipe.volume_unit): Values {
  const diluent = (recipe.diluent ?? '').toLowerCase()
  return {
    volume: String(volume),
    volume__unit: CALC_UNIT[unit],
    // The calculator knows three diluents. Water and PBS are themselves;
    // anything else a recipe names (RPMI, a base medium) is "base medium",
    // because that is what it is being made up with.
    diluent: !diluent || /water|h2o|dh₂o|milliq/.test(diluent) ? 'water' : diluent.includes('pbs') ? 'pbs' : 'medium',
    components: recipe.components
      .filter(fromStock)
      .map((c) => ({ name: c.name, stock: String(c.stock), final: String(c.final), unit: c.unit ?? '' })),
  }
}

// ------------------------------------------------------------------ lists

/** Every tag used, each once, in alphabetical order. */
export function allTags(recipes: Recipe[]): string[] {
  const set = new Set<string>()
  for (const r of recipes) if (!r.deleted_at) for (const t of r.tags) set.add(t)
  return [...set].sort((a, b) => a.localeCompare(b))
}

/** Recipes whose name, kind, tags or components match, best match first. */
export function searchRecipes(query: string, recipes: Recipe[], limit = 500): Recipe[] {
  const q = query.trim().toLowerCase()
  const live = recipes.filter((r) => !r.deleted_at)
  const byName = (a: Recipe, b: Recipe) => a.name.localeCompare(b.name)
  if (!q) return live.slice().sort(byName).slice(0, limit)
  const scored: { r: Recipe; s: number }[] = []
  for (const r of live) {
    const name = r.name.toLowerCase()
    const s = name === q
      ? 0
      : name.startsWith(q)
        ? 1
        : name.includes(q)
          ? 2
          : r.tags.some((t) => t.toLowerCase().includes(q))
            ? 3
            : r.components.some((c) => c.name.toLowerCase().includes(q))
              ? 4
              : [r.notes, r.steps, r.source].some((x) => x?.toLowerCase().includes(q))
                ? 5
                : -1
    if (s >= 0) scored.push({ r, s })
  }
  return scored.sort((a, b) => a.s - b.s || byName(a.r, b.r)).slice(0, limit).map((x) => x.r)
}

/** The recipe a protocol step means: the one it is linked to, else one with exactly its name. */
export function recipeFor(step: { recipeId?: string | null; name: string }, recipes: Recipe[]): Recipe | undefined {
  const live = recipes.filter((r) => !r.deleted_at)
  if (step.recipeId) {
    const linked = live.find((r) => r.id === step.recipeId)
    if (linked) return linked
  }
  const name = step.name.trim().toLowerCase()
  if (!name) return undefined
  const same = live.filter((r) => r.name.trim().toLowerCase() === name)
  return same.length === 1 ? same[0] : undefined
}

/** The reagents a recipe's components point at, so a page can link to the shelf. */
export function componentReagents(recipe: Recipe, reagents: Reagent[]): Map<string, Reagent> {
  const out = new Map<string, Reagent>()
  for (const c of recipe.components) {
    if (!c.reagentId) continue
    const r = reagents.find((x) => x.id === c.reagentId && !x.deleted_at)
    if (r) out.set(c.id, r)
  }
  return out
}

/** One line for a list or an export: "Medium · 500 mL · 6 components". */
export function recipeLine(r: Recipe): string {
  const kind = RECIPE_KINDS.find((k) => k.id === r.kind)?.label ?? r.kind
  const n = r.components.length
  return [kind, `${round(r.volume)} ${r.volume_unit}`, `${n} ${n === 1 ? 'component' : 'components'}`, r.shelf_life_days ? `keeps ${r.shelf_life_days} days` : null]
    .filter(Boolean)
    .join(' · ')
}
