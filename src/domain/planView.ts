import { useSyncExternalStore } from 'react'
import { addDays, today, weekdayOf, weekOf } from './calendar'

// The plan overview (V2.3.0): the first tab shows one of five views, picked
// from the bar at its top. Which one it opens on, and whether "This week"
// rolls over to next week late in the week, are settings kept on this device;
// the tab is named after the view it opens on.

export type PlanView = 'yesterday' | 'today' | 'tomorrow' | 'thisweek' | 'nextweek' | 'lastweek'

/** `bar` is the label on the phone's view bar, where five full names do not fit. */
export const PLAN_VIEWS: { id: PlanView; label: string; short: string; bar: string }[] = [
  { id: 'yesterday', label: 'Yesterday', short: 'Yesterday', bar: 'Yest.' },
  { id: 'today', label: 'Today', short: 'Today', bar: 'Today' },
  { id: 'tomorrow', label: 'Tomorrow', short: 'Tomorrow', bar: 'Tmrw' },
  { id: 'thisweek', label: 'This week', short: 'Week', bar: 'This wk' },
  { id: 'nextweek', label: 'Next week', short: 'Week', bar: 'Next wk' },
]

/** Not on the bar, but Search offers it ("last week"). */
const LAST_WEEK = { id: 'lastweek' as const, label: 'Last week', short: 'Week', bar: 'Last wk' }
const ALL_VIEWS = [...PLAN_VIEWS, LAST_WEEK]

export interface PlanSettings {
  /** The view the first tab opens on. */
  start: PlanView
  /** From Thursday on, "This week" opens on next week instead. */
  rollover: boolean
}

export const PLAN_DEFAULTS: PlanSettings = { start: 'today', rollover: true }
const KEY = 'axolotl:plan'
const listeners = new Set<() => void>()
let cached: PlanSettings | null = null

export function planSettings(): PlanSettings {
  if (cached) return cached
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<PlanSettings>
    cached = { ...PLAN_DEFAULTS, ...saved }
    if (!PLAN_VIEWS.some((v) => v.id === cached!.start)) cached.start = 'today'
  } catch {
    cached = { ...PLAN_DEFAULTS }
  }
  return cached
}

export function setPlanSettings(patch: Partial<PlanSettings>) {
  cached = { ...planSettings(), ...patch }
  try {
    localStorage.setItem(KEY, JSON.stringify(cached))
  } catch {
    // private window: this visit only
  }
  listeners.forEach((l) => l())
}

export function usePlanSettings(): PlanSettings {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l)
      return () => listeners.delete(l)
    },
    planSettings,
    planSettings,
  )
}

/** Thursday to Sunday: late enough in the week that next week is what you are planning. */
export const lateInWeek = (day: string) => [4, 5, 6, 0].includes(weekdayOf(day))

/** The view the first tab actually opens on today, after the Thursday rule. */
export function openingView(s: PlanSettings, day = today()): PlanView {
  return s.start === 'thisweek' && s.rollover && lateInWeek(day) ? 'nextweek' : s.start
}

export const viewInfo = (v: PlanView) => ALL_VIEWS.find((x) => x.id === v) ?? PLAN_VIEWS[1]

/** The tab's name: whichever view it opens on. */
export function planLabel(s: PlanSettings, day = today()): { label: string; short: string } {
  const v = viewInfo(openingView(s, day))
  return { label: v.label, short: v.short }
}

export function usePlanLabel() {
  return planLabel(usePlanSettings())
}

/** The days a view covers. */
export function daysOf(v: PlanView, day = today()): string[] {
  switch (v) {
    case 'yesterday':
      return [addDays(day, -1)]
    case 'today':
      return [day]
    case 'tomorrow':
      return [addDays(day, 1)]
    case 'thisweek':
      return weekOf(day)
    case 'nextweek':
      return weekOf(addDays(day, 7))
    case 'lastweek':
      return weekOf(addDays(day, -7))
  }
}

export const isPlanView = (v: string | null | undefined): v is PlanView => ALL_VIEWS.some((x) => x.id === v)
