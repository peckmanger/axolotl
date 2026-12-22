import { useMemo } from 'react'
import { cleanSequence } from '../domain/enzymes'
import { digestPlan, dnaProducts, fragmentKey, fragmentLabel, pcrPlan, productKey, type DnaProduct } from '../domain/dnaPlans'
import { useCalcRules } from '../domain/calcRules'
import type { DigestModule, Module, PcrModule, SequenceModule } from '../domain/modules'
import { usePlasmids, usePrimers } from '../plasmids/PlasmidsPages'
import { useEnzymes } from '../plasmids/useEnzymes'
import { polymerase } from '../calc/polymerases'
import { bpLabel } from '../domain/enzymes'

// What the DNA elements in a protocol need to know about each other: which
// sequence a tool points at, and which numbered fragments exist so far.
//
// The numbering is worked out from the protocol itself rather than stored, so
// deleting the first digest renumbers everything after it — the same way the
// #Fragment counter in a step's text behaves.

export interface Template {
  name: string
  sequence: string
  circular: boolean
  /** The plasmid record behind it, when it came from the repository. */
  plasmidId?: string
  /** Why there is no sequence, when there is none. */
  problem?: string
}

/** The sequence elements in a protocol, in order, for a "which one?" dropdown. */
export const sequenceModules = (modules: Module[]): SequenceModule[] => modules.filter((m): m is SequenceModule => m.type === 'sequence')

/** The sequence a sequence element stands for: from the repository, or written into the protocol. */
export function useTemplate(m: SequenceModule | undefined): Template | null {
  const plasmids = usePlasmids()
  return useMemo(() => {
    if (!m) return null
    if (m.plasmidId) {
      const p = plasmids.find((x) => x.id === m.plasmidId)
      if (!p) return { name: m.name || 'Plasmid', sequence: '', circular: m.circular, problem: 'That plasmid is not in the repository on this device.' }
      const sequence = cleanSequence(p.sequence ?? '')
      return {
        name: p.name,
        sequence,
        circular: p.circular,
        plasmidId: p.id,
        problem: sequence ? undefined : 'This plasmid has no sequence saved, only its length, so the tools cannot work on it.',
      }
    }
    const sequence = cleanSequence(m.sequence ?? '')
    return { name: m.name || 'Sequence', sequence, circular: m.circular, problem: sequence ? undefined : 'Paste or upload a sequence first.' }
  }, [m, plasmids])
}

/** The template a PCR or digest element points at. */
export function useTemplateFor(modules: Module[] | undefined, templateModule: string | undefined): Template | null {
  const chosen = modules?.find((x): x is SequenceModule => x.type === 'sequence' && x.id === templateModule)
  return useTemplate(chosen)
}

/** A primer's sequence: from the repository when one is chosen, or typed in. */
export function usePrimerSequence(primerId: string | undefined, typed: string | undefined): { name: string; sequence: string } {
  const primers = usePrimers()
  return useMemo(() => {
    if (primerId) {
      const p = primers.find((x) => x.id === primerId)
      return { name: p?.name ?? 'Primer', sequence: cleanSequence(p?.sequence ?? '') }
    }
    return { name: 'Typed in', sequence: cleanSequence(typed ?? '') }
  }, [primerId, typed, primers])
}

/**
 * Every numbered fragment the protocol makes, in step order. A digest gives
 * the fragments it keeps; a PCR gives its product when it is kept.
 *
 * This needs each tool's own template to know a length, so it is a hook: the
 * sequences come from the repository.
 */
export function useDnaProducts(modules: Module[] | undefined): DnaProduct[] {
  const plasmids = usePlasmids()
  const primers = usePrimers()
  const enzymes = useEnzymes()
  const rules = useCalcRules()
  return useMemo(() => {
    if (!modules) return []
    const sequenceOf = (id: string | undefined): { sequence: string; circular: boolean; name: string } => {
      const s = modules.find((x): x is SequenceModule => x.type === 'sequence' && x.id === id)
      if (!s) return { sequence: '', circular: true, name: 'no sequence' }
      if (s.plasmidId) {
        const p = plasmids.find((x) => x.id === s.plasmidId)
        return { sequence: cleanSequence(p?.sequence ?? ''), circular: p?.circular ?? s.circular, name: p?.name ?? s.name }
      }
      return { sequence: cleanSequence(s.sequence ?? ''), circular: s.circular, name: s.name || 'Sequence' }
    }
    const primerSeq = (id: string | undefined, typed: string | undefined) =>
      id ? cleanSequence(primers.find((p) => p.id === id)?.sequence ?? '') : cleanSequence(typed ?? '')

    return dnaProducts(modules, (m) => {
      if (m.type === 'pcr') {
        const mod = m as PcrModule
        if (!mod.keepProduct) return []
        const t = sequenceOf(mod.templateModule)
        const pol = polymerase(mod.polymeraseId)
        const plan = pcrPlan({
          template: t.sequence,
          circular: t.circular,
          forward: primerSeq(mod.forwardPrimerId, mod.forward),
          reverse: primerSeq(mod.reversePrimerId, mod.reverse),
          polymeraseId: mod.polymeraseId,
          secPerKb: pol.secPerKb,
          minExtendS: pol.minExtendS,
          conditions: rules.tm,
        })
        return plan.productBp ? [{ bp: plan.productBp, from: `PCR on ${t.name}` }] : []
      }
      const mod = m as DigestModule
      const t = sequenceOf(mod.templateModule)
      if (!t.sequence || !mod.enzymes.length) return []
      const plan = digestPlan({
        ...rules.digest,
        dnaUg: mod.dnaUg,
        dnaNgPerUl: mod.dnaNgPerUl,
        reactionUl: mod.reactionUl,
        sequence: t.sequence,
        circular: t.circular,
        enzymes: mod.enzymes,
        enzymes_: enzymes,
      })
      return plan.fragments
        .filter((f) => mod.keep.includes(fragmentKey(f)))
        .map((f) => ({ bp: f.bp, from: `${mod.enzymes.join(' + ')} on ${t.name} · ${fragmentLabel(f)}` }))
    })
  }, [modules, plasmids, primers, enzymes, rules])
}

/** The products made before this module: what a Gibson step or a gel can pick from. */
export function productsBefore(products: DnaProduct[], modules: Module[] | undefined, moduleId: string): DnaProduct[] {
  if (!modules) return products
  const at = modules.findIndex((m) => m.id === moduleId)
  if (at < 0) return products
  const before = new Set(modules.slice(0, at).map((m) => m.id))
  return products.filter((p) => before.has(p.moduleId))
}

/** "Fragment 2 · 1.2 kb" — how a product reads in a picker. */
export const productLabel = (p: DnaProduct) => `${p.label} · ${bpLabel(p.bp)}`

export { productKey }
