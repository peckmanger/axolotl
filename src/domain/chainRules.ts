import { useSyncExternalStore } from 'react'

// The settings behind V2.2.0's automatic behaviour, kept on this device like
// the other editor settings. Each is on by default and can be switched off in
// Settings → Protocol editor.

export interface ChainSettings {
  /** Recompute a chained calculator when the one it takes from changes. */
  reflow: boolean
  /** Fill reactions / PCRs / conditions from the conditions above (arms × replicates). */
  countFromConditions: boolean
  /** Put a vehicle arm first when the conditions name a solvent. */
  suggestVehicle: boolean
}

const KEY = 'axolotl:chain-rules'
export const CHAIN_DEFAULTS: ChainSettings = { reflow: true, countFromConditions: true, suggestVehicle: true }
const listeners = new Set<() => void>()
let cached: ChainSettings | null = null

export function chainSettings(): ChainSettings {
  if (cached) return cached
  try {
    cached = { ...CHAIN_DEFAULTS, ...(JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<ChainSettings>) }
  } catch {
    cached = { ...CHAIN_DEFAULTS }
  }
  return cached
}

export function setChainSettings(patch: Partial<ChainSettings>) {
  cached = { ...chainSettings(), ...patch }
  try {
    localStorage.setItem(KEY, JSON.stringify(cached))
  } catch {
    // private window: for this visit only
  }
  listeners.forEach((l) => l())
}

export function useChainSettings(): ChainSettings {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l)
      return () => listeners.delete(l)
    },
    chainSettings,
    chainSettings,
  )
}
