import type { CalcKind } from '../domain/modules'
import type { CalcResult, Values } from './types'

// How a protocol step and a calculator talk to each other.
//
// The step opens the calculator in a tab of its own with a target id. When
// you press "Use these numbers", the answer is left where the step that asked
// will find it, and the step saves it: the builder into the module, a run
// into the run record. The calculator never writes to storage itself, so two
// tabs can never fight over the same protocol file.
//
// The answer travels two ways, because a tab inside the app is unmounted
// while you are looking at another one: it is held in a pending store for the
// step to collect when it comes back, and posted on a BroadcastChannel for a
// step that is open in a real second window.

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
  outputs?: CalcResult['outputs']
  savedAt: string
}

const CHANNEL = 'axolotl-calc'

/** A target id saying which module asked, and (for a run) which run it belongs to. */
export const calcTarget = (moduleId: string, runId?: string) => (runId ? `run:${runId}:${moduleId}` : `module:${moduleId}`)

/** A target for a calculation that belongs to one experiment (changed from the protocol, or added). */
export const experimentCalcTarget = (experimentId: string, calcId: string) => `exp:${experimentId}:${calcId}`

/** The in-app path for a calculator, with who asked and what they had typed. */
export function calcUrl(calc: string, target: string, label: string, inputs?: Values, locked?: Record<string, string>): string {
  const q = new URLSearchParams({ for: target, label })
  if (inputs && Object.keys(inputs).length) q.set('inputs', encodeURIComponent(JSON.stringify(inputs)))
  if (locked && Object.keys(locked).length) q.set('locked', encodeURIComponent(JSON.stringify(locked)))
  return `/calc/${calc}?${q}`
}

/** A calculator on its own, opened with some fields already filled (a result handed on). */
export function plainCalcUrl(calc: string, inputs: Values): string {
  return `/calc/${calc}?${new URLSearchParams({ inputs: encodeURIComponent(JSON.stringify(inputs)) })}`
}

/** Answers waiting for a step that is not on screen at the moment. */
const pending = new Map<string, CalcAnswer>()

export function answerCalc(target: string, answer: CalcAnswer) {
  pending.set(target, answer)
  try {
    const ch = new BroadcastChannel(CHANNEL)
    ch.postMessage({ target, answer })
    ch.close()
  } catch {
    // no channel in this browser: the user can still read the numbers
  }
}

/** Listens for the answer to one target, and takes any that is already waiting. */
export function onCalcAnswer(target: string, fn: (a: CalcAnswer) => void): () => void {
  const waiting = pending.get(target)
  if (waiting) {
    pending.delete(target)
    fn(waiting)
  }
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

/** Takes the answer waiting for one target, if there is one. */
export function takeCalcAnswer(target: string): CalcAnswer | undefined {
  const a = pending.get(target)
  if (a) pending.delete(target)
  return a
}

/**
 * Listens for answers to any target `accept` says yes to. Used by the protocol
 * builder, which collects the answer for every calculator in the protocol
 * whether or not that step's card is open at the moment.
 */
export function onAnyCalcAnswer(accept: (target: string) => boolean, fn: (target: string, a: CalcAnswer) => void): () => void {
  try {
    const ch = new BroadcastChannel(CHANNEL)
    ch.onmessage = (e: MessageEvent<{ target: string; answer: CalcAnswer }>) => {
      if (e.data?.target && accept(e.data.target)) {
        pending.delete(e.data.target)
        fn(e.data.target, e.data.answer)
      }
    }
    return () => ch.close()
  } catch {
    return () => undefined
  }
}
