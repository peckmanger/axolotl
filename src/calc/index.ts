import type { CalcKind } from '../domain/modules'
import { agaroseGel, dilution, molarity, percent, rcfRpm } from './basic'
import { mediumBuffer } from './buffer'
import { cultureSplit } from './culture'
import { gibson, masterMix, pcrMix, sdsPage } from './molecular'
import { stockSolution } from './stock'
import type { CalcDef, Values } from './types'

export const CALCULATORS: CalcDef[] = [molarity, stockSolution, dilution, percent, agaroseGel, rcfRpm, sdsPage, pcrMix, gibson, masterMix, mediumBuffer, cultureSplit]

export const calcDef = (id: string): CalcDef | undefined => CALCULATORS.find((c) => c.id === id)

/** What a protocol step shows: the summary plus the numbers that matter. */
export interface SavedResult {
  calc: CalcKind
  inputs: Values
  summary: string
  rows: { label: string; value: string }[]
  savedAt: string
}

export * from './format'
export * from './types'
