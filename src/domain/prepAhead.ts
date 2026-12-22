import { addDays, weekdayOf } from './calendar'
import type { Module } from './modules'
import type { Recipe } from './recipes'
import { volumeText } from './recipes'
import { effectiveExpiry, lotsOf, type Reagent, type ReagentLot } from './reagents'
import type { Task } from './tasks'
import type { WorkingHours } from './workingHours'

// Prep-ahead (V2.27.0): what has to be made, ordered or booked before the
// days you have planned, and by when.
//
// It reads what is already in the app rather than asking you to keep a second
// list: the experiments planned in the days ahead, the protocols they run,
// the recipe book, the reagent lots on the shelf, and the equipment a
// protocol says to book. Three kinds of answer:
//
//   make   a reagent step whose reagent comes from a recipe. Made close to
//          the day it is used, because a fresh buffer is the point, but not
//          so close that it is being made while the experiment waits.
//   order  a reagent with nothing usable on the shelf for that day: no lot
//          in stock, or every lot expired by then.
//   book   an equipment step, by its own lead time.
//
// Every number here is a setting (Settings → Prep-ahead), because how long
// ordering takes is a fact about your supplier, not about the app.

export type PrepKind = 'make' | 'order' | 'book'

export const PREP_KINDS: { id: PrepKind; label: string; verb: string }[] = [
  { id: 'make', label: 'To make', verb: 'Make' },
  { id: 'order', label: 'To order', verb: 'Order' },
  { id: 'book', label: 'To book', verb: 'Book' },
]

export interface PrepRules {
  /** Days before it is needed to make something up. */
  makeLeadDays: number
  /** Days before it is needed to order something that is not on the shelf. */
  orderLeadDays: number
  /** Days before it is needed to book a piece of kit, when the step does not say. */
  bookLeadDays: number
  /** Count only working days (Settings → Working hours) when stepping back. */
  workDaysOnly: boolean
  /** How far ahead to look, in days. */
  horizonDays: number
}

export const PREP_DEFAULTS: PrepRules = { makeLeadDays: 1, orderLeadDays: 5, bookLeadDays: 3, workDaysOnly: true, horizonDays: 14 }

export interface PrepItem {
  /** Stable across re-renders and days, so a to-do can be matched to it. */
  id: string
  kind: PrepKind
  /** "Complete medium · 500 mL". */
  what: string
  /** Why it is on the list: the experiment and the day. */
  why: string
  /** The day it is needed. */
  forDay: string
  /** The last day it can be done and still be ready. */
  byDay: string
  /** The day it is needed has a protocol step behind it; this is where to look. */
  to: string
  /** True when `byDay` has already gone. */
  late: boolean
  recipeId?: string
  reagentId?: string
  /** A to-do that already covers it, matched on its title. */
  task?: Task
}

export interface PrepExperiment {
  id: string
  name: string
  day: string
  /** The protocol versions it runs, as they are read for the plan. */
  versions: { name: string; modules: Module[] }[]
}

export interface PrepInput {
  today: string
  /** The days being looked at, e.g. next week. */
  days: string[]
  experiments: PrepExperiment[]
  recipes: Recipe[]
  reagents: Reagent[]
  lots: ReagentLot[]
  tasks?: Task[]
  hours?: WorkingHours
  rules?: Partial<PrepRules>
}

/** The day `n` days before, counting only the days you work when asked to. */
export function leadDay(day: string, n: number, workDays?: number[]): string {
  if (n <= 0) return day
  if (!workDays || workDays.length === 0) return addDays(day, -n)
  let left = n
  let at = day
  // Stop well before an infinite loop if a week has no working days at all.
  for (let guard = 0; guard < 400 && left > 0; guard++) {
    at = addDays(at, -1)
    if (workDays.includes(weekdayOf(at))) left--
  }
  return at
}

/** The title a to-do made from this item carries, and the one that matches it. */
export const prepTaskTitle = (item: PrepItem): string => `${PREP_KINDS.find((k) => k.id === item.kind)?.verb ?? 'Do'}: ${item.what}`

const sameTitle = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase()

/** Is there a lot of this reagent that is in stock and still good on that day? */
export function usableOn(reagent: Reagent, lots: ReagentLot[], day: string): boolean {
  return lotsOf(reagent.id, lots).some((l) => {
    if (l.status === 'finished') return false
    const e = effectiveExpiry(l)
    return !e || e.day >= day
  })
}

/** What a batch of a recipe should say in the list: its name and the volume it is written for. */
const recipeWhat = (recipe: Recipe): string => `${recipe.name} · ${recipe.volume} ${recipe.volume_unit}`

/**
 * The week's prep list. One line per thing, whichever experiment asks for it
 * first: making the same buffer twice for two experiments on the same day is
 * one job.
 */
export function prepAhead(input: PrepInput): PrepItem[] {
  const rules = { ...PREP_DEFAULTS, ...input.rules }
  const workDays = rules.workDaysOnly ? input.hours?.days : undefined
  const inRange = new Set(input.days)
  const out = new Map<string, PrepItem>()
  const recipeById = (id: string | null | undefined) => (id ? input.recipes.find((r) => r.id === id && !r.deleted_at) : undefined)
  const recipeByName = (name: string) => {
    const same = input.recipes.filter((r) => !r.deleted_at && r.name.trim().toLowerCase() === name.trim().toLowerCase())
    return same.length === 1 ? same[0] : undefined
  }

  const add = (item: PrepItem) => {
    const was = out.get(item.id)
    // The earliest day something is needed is the one that sets the deadline.
    if (!was || item.byDay < was.byDay) out.set(item.id, item)
  }
  // Something to make or to book is a job per day: a buffer used on Monday and
  // again on Thursday is made twice, and a microscope is booked for each day.
  // Something to order is ordered once, by the earliest day it is needed.

  for (const x of input.experiments) {
    if (!inRange.has(x.day)) continue
    const why = `${x.name} · ${x.day}`
    for (const v of x.versions) {
      for (const m of v.modules) {
        if (m.type === 'reagent' && m.name.trim()) {
          const recipe = recipeById(m.recipeId) ?? recipeByName(m.name)
          if (recipe) {
            // Made as late as it can be: the lead time, or the shelf life if
            // that is shorter, because a buffer that keeps two days cannot be
            // made five days early.
            const lead = recipe.shelf_life_days !== null ? Math.min(rules.makeLeadDays, recipe.shelf_life_days) : rules.makeLeadDays
            add({
              id: `make:${recipe.id}:${x.day}`,
              kind: 'make',
              what: recipeWhat(recipe),
              why,
              forDay: x.day,
              byDay: leadDay(x.day, lead, workDays),
              to: `/recipes/${recipe.id}`,
              late: false,
              recipeId: recipe.id,
            })
            continue
          }
          const reagent = input.reagents.find((r) => !r.deleted_at && (m.reagentId ? r.id === m.reagentId : r.name.trim().toLowerCase() === m.name.trim().toLowerCase()))
          if (reagent && !usableOn(reagent, input.lots, x.day)) {
            add({
              id: `order:${reagent.id}`,
              kind: 'order',
              what: `${reagent.name}${reagent.catalogue_no ? ` · ${reagent.catalogue_no}` : ''}`,
              why,
              forDay: x.day,
              byDay: leadDay(x.day, rules.orderLeadDays, workDays),
              to: `/reagents/${reagent.id}`,
              late: false,
              reagentId: reagent.id,
            })
          }
          continue
        }
        if (m.type === 'equipment' && m.name.trim()) {
          const lead = m.leadDays > 0 ? m.leadDays : rules.bookLeadDays
          add({
            id: `book:${m.name.trim().toLowerCase()}:${x.day}`,
            kind: 'book',
            what: m.name.trim(),
            why,
            forDay: x.day,
            byDay: leadDay(x.day, lead, workDays),
            to: `/experiments/${x.id}`,
            late: false,
          })
        }
      }
    }
  }

  const items = [...out.values()].map((item) => ({
    ...item,
    late: item.byDay < input.today,
    task: (input.tasks ?? []).find((t) => !t.deleted_at && sameTitle(t.title, prepTaskTitle(item))),
  }))
  return items.sort((a, b) => a.byDay.localeCompare(b.byDay) || a.kind.localeCompare(b.kind) || a.what.localeCompare(b.what))
}

/** What the pane says at the top: "3 to make, 1 to order". */
export function prepSummary(items: PrepItem[]): string {
  const counts = PREP_KINDS.map((k) => ({ k, n: items.filter((i) => i.kind === k.id).length })).filter((c) => c.n > 0)
  if (!counts.length) return 'Nothing to prepare'
  return counts.map((c) => `${c.n} ${c.k.label.toLowerCase()}`).join(', ')
}

/** A volume written for a person, exported for the pane and its tests. */
export { volumeText }
