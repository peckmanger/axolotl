import { useSyncExternalStore } from 'react'
import { PREP_DEFAULTS, type PrepRules } from '../domain/prepAhead'

// The Prep-ahead settings (V2.27.0): the lead times and whether the pane
// shows at all. Kept on this device, like the plan overview's own settings —
// the computer is where you plan, and ordering times are the same wherever
// you look them up.

export interface PrepSettings extends PrepRules {
  /** Show the pane in the week views. */
  show: boolean
}

export const PREP_SETTINGS_DEFAULTS: PrepSettings = { ...PREP_DEFAULTS, show: true }

const KEY = 'axolotl:prep'
const listeners = new Set<() => void>()
let cached: PrepSettings | null = null

const clampInt = (v: unknown, min: number, max: number, fallback: number) => {
  const n = Number(v)
  return Number.isFinite(n) ? Math.min(Math.max(Math.round(n), min), max) : fallback
}

export function prepSettings(): PrepSettings {
  if (cached) return cached
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<PrepSettings>
    cached = {
      makeLeadDays: clampInt(saved.makeLeadDays, 0, 60, PREP_DEFAULTS.makeLeadDays),
      orderLeadDays: clampInt(saved.orderLeadDays, 0, 180, PREP_DEFAULTS.orderLeadDays),
      bookLeadDays: clampInt(saved.bookLeadDays, 0, 180, PREP_DEFAULTS.bookLeadDays),
      horizonDays: clampInt(saved.horizonDays, 1, 90, PREP_DEFAULTS.horizonDays),
      workDaysOnly: saved.workDaysOnly ?? PREP_DEFAULTS.workDaysOnly,
      show: saved.show ?? true,
    }
  } catch {
    cached = { ...PREP_SETTINGS_DEFAULTS }
  }
  return cached
}

export function setPrepSettings(patch: Partial<PrepSettings>) {
  cached = { ...prepSettings(), ...patch }
  try {
    localStorage.setItem(KEY, JSON.stringify(cached))
  } catch {
    // private window: this visit only
  }
  listeners.forEach((l) => l())
}

export function resetPrepSettings() {
  setPrepSettings({ ...PREP_SETTINGS_DEFAULTS })
}

export function usePrepSettings(): PrepSettings {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l)
      return () => listeners.delete(l)
    },
    prepSettings,
    prepSettings,
  )
}

/** Forgets the cache: only the tests need this. */
export function clearPrepCacheForTests() {
  cached = null
}
