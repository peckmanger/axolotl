import type { CalcKind } from '../domain/modules'
import type { CalcResult, Values } from './types'

// How a protocol step and a calculator talk to each other.
//
// The step opens the calculator in its own tab (a new window on the Mac, the
// same window on the phone) with a target id. When you press "Use these
// numbers", the result travels back over a BroadcastChannel to the tab that
// opened it, which saves it: the builder into the module, a run into the run
// record. The calculator tab never writes to storage itself, so two tabs can
// never fight over the same protocol file.

export interface CalcRequest {
  target: string
  label: string
}

export interface CalcAnswer {
  calc: CalcKind
  inputs: Values
  summary: string
  rows: { label: string; value: string }[]
  table?: CalcResult['table']
  tables?: CalcResult['tables']
  savedAt: string
}

const CHANNEL = 'axolotl-calc'

/** A target id saying which module asked, and (for a run) which run it belongs to. */
export const calcTarget = (moduleId: string, runId?: string) => (runId ? `run:${runId}:${moduleId}` : `module:${moduleId}`)

export function calcUrl(calc: string, target: string, label: string, inputs?: Values): string {
  const q = new URLSearchParams({ for: target, label })
  if (inputs && Object.keys(inputs).length) q.set('inputs', encodeURIComponent(JSON.stringify(inputs)))
  return `${import.meta.env.BASE_URL.replace(/\/$/, '')}/calc/${calc}?${q}`
}

/**
 * Opens the calculator. On a wide screen it gets its own tab so the protocol
 * stays visible; on a phone there is no room for that, so it opens here.
 */
export function openCalculator(url: string, navigate: (to: string) => void) {
  const roomy = typeof window !== 'undefined' && window.matchMedia?.('(min-width: 900px)').matches
  if (roomy) {
    const w = window.open(url, '_blank', 'noopener=no')
    if (w) return true
  }
  navigate(url.replace(import.meta.env.BASE_URL.replace(/\/$/, ''), '') || '/')
  return false
}

export function answerCalc(target: string, answer: CalcAnswer) {
  try {
    const ch = new BroadcastChannel(CHANNEL)
    ch.postMessage({ target, answer })
    ch.close()
  } catch {
    // no channel in this browser: the user can still read the numbers
  }
}

/** Listens for the answer to one target. */
export function onCalcAnswer(target: string, fn: (a: CalcAnswer) => void): () => void {
  try {
    const ch = new BroadcastChannel(CHANNEL)
    ch.onmessage = (e: MessageEvent<{ target: string; answer: CalcAnswer }>) => {
      if (e.data?.target === target) fn(e.data.answer)
    }
    return () => ch.close()
  } catch {
    return () => undefined
  }
}
