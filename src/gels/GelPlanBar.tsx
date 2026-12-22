import { useEffect, useMemo, useRef } from 'react'
import { bpLabel } from '../domain/enzymes'
import { expectedLabel, planLanes, runEstimate, suggestLadder, suggestPercent, uncutForms, uncutLabel, unresolvable, type LanePlanSource } from '../domain/gelPlan'
import { useCalcRules } from '../domain/calcRules'
import { digestControls, digestPlan, pcrPlan, PCR_CONTROLS } from '../domain/dnaPlans'
import { newLane, type GelData } from '../domain/gels'
import { conditionsFor } from '../domain/conditions'
import { moduleSummary, type GelModule, type Module } from '../domain/modules'
import { polymerase } from '../calc/polymerases'
import { useEnzymes } from '../plasmids/useEnzymes'
import { usePrimers, usePlasmids } from '../plasmids/PlasmidsPages'
import { cleanSequence } from '../domain/enzymes'
import { useLadders } from './GelEditor'

// The gel plan (V2.24.0): a gel element can say which step it analyses, and
// from that it works out the percentage, the ladder, the run time and the
// loading pattern — ladder, each sample, then the controls.
//
// Nothing is applied behind your back unless you ask for it: the bar shows
// what it would do and a button puts it into the lanes, because a gel you
// poured at 1 % should not silently become 1.5 % when you tick another
// fragment. "Keep the lanes in step with it" turns that into an automatic
// one, which is the setting that governs the behaviour.

/** Which steps a gel can analyse: the DNA tools before it. */
export function analysableSteps(modules: Module[] | undefined, gelId: string): Module[] {
  if (!modules) return []
  const at = modules.findIndex((m) => m.id === gelId)
  const before = at < 0 ? modules : modules.slice(0, at)
  return before.filter((m) => m.type === 'digest' || m.type === 'pcr' || m.type === 'gibson')
}

/** What the chosen step loads onto a gel: one entry per tube, controls marked. */
export function useLaneSource(modules: Module[] | undefined, analyses: string | undefined): LanePlanSource | null {
  const rules = useCalcRules()
  const enzymes = useEnzymes()
  const plasmids = usePlasmids()
  const primers = usePrimers()
  return useMemo(() => {
    const m = modules?.find((x) => x.id === analyses)
    if (!m || !modules) return null
    const sequenceOf = (id: string | undefined) => {
      const s = modules.find((x) => x.type === 'sequence' && x.id === id)
      if (!s || s.type !== 'sequence') return { sequence: '', circular: true, name: 'sequence' }
      if (s.plasmidId) {
        const p = plasmids.find((x) => x.id === s.plasmidId)
        return { sequence: cleanSequence(p?.sequence ?? ''), circular: p?.circular ?? true, name: p?.name ?? s.name }
      }
      return { sequence: cleanSequence(s.sequence ?? ''), circular: s.circular, name: s.name || 'Sequence' }
    }
    const arms = conditionsFor(modules, m.id)?.arms ?? []

    if (m.type === 'digest') {
      const t = sequenceOf(m.templateModule)
      const plan = digestPlan({
        ...rules.digest,
        dnaUg: m.dnaUg,
        dnaNgPerUl: m.dnaNgPerUl,
        reactionUl: m.reactionUl,
        sequence: t.sequence,
        circular: t.circular,
        enzymes: m.enzymes,
        enzymes_: enzymes,
      })
      const all = plan.fragments.map((f) => f.bp)
      const samples = arms.length
        ? arms.map((a) => ({ name: `${m.enzymes.join(' + ')} · ${a.name}`, sizes: all }))
        : [{ name: m.enzymes.join(' + ') || 'Digest', sizes: all }]
      // The uncut lane. A circular plasmid does not run at its length: the
      // supercoiled form runs ahead of it and the nicked, open circle behind
      // it, so the lane is drawn as those two apparent sizes (V2.25.0). A
      // linear template has only one form, and runs where its length says.
      const fullBp = cleanSequence(t.sequence).length
      const forms = t.circular ? uncutForms(fullBp, rules.gel) : []
      const controls = m.includeControls
        ? digestControls(m.enzymes).map((c) => {
            const uncut = c.label.startsWith('No-enzyme')
            if (uncut)
              return {
                name: c.label,
                sizes: forms.length ? forms.map((f) => f.apparent) : [fullBp].filter((n) => n > 0),
                control: true,
                expected: forms.length ? uncutLabel(fullBp, rules.gel) : undefined,
                note: forms.length
                  ? 'Uncut plasmid is supercoiled: it runs ahead of its length, with the nicked open circle behind it. Neither band is at 1× unless it is cut.'
                  : 'Uncut: a linear template runs at its length.',
              }
            // One enzyme alone cuts only at its own sites.
            return {
              name: c.label,
              sizes: digestPlan({
                ...rules.digest,
                dnaUg: m.dnaUg,
                dnaNgPerUl: m.dnaNgPerUl,
                reactionUl: m.reactionUl,
                sequence: t.sequence,
                circular: t.circular,
                enzymes: [c.label.replace(' alone', '')],
                enzymes_: enzymes,
              }).fragments.map((f) => f.bp),
              control: true,
              note: undefined,
            }
          })
        : []
      return { what: `the digest · ${moduleSummary(m)}`, samples: [...samples, ...controls] }
    }

    if (m.type === 'pcr') {
      const t = sequenceOf(m.templateModule)
      const seqOf = (id: string | undefined, typed: string | undefined) =>
        id ? cleanSequence(primers.find((p) => p.id === id)?.sequence ?? '') : cleanSequence(typed ?? '')
      const pol = polymerase(m.polymeraseId)
      const plan = pcrPlan({
        template: t.sequence,
        circular: t.circular,
        forward: seqOf(m.forwardPrimerId, m.forward),
        reverse: seqOf(m.reversePrimerId, m.reverse),
        polymeraseId: m.polymeraseId,
        secPerKb: pol.secPerKb,
        minExtendS: pol.minExtendS,
        conditions: rules.tm,
      })
      const sizes = plan.productBp ? [plan.productBp] : []
      const samples = arms.length
        ? arms.map((a) => ({ name: `PCR · ${a.name}`, sizes }))
        : Array.from({ length: Math.max(1, m.reactions) }, (_, i) => ({ name: m.reactions > 1 ? `PCR ${i + 1}` : 'PCR product', sizes }))
      const controls = PCR_CONTROLS.filter((c) => m.controls.includes(c.id)).map((c) => ({
        name: c.label,
        sizes: c.id === 'positive' ? sizes : [],
        control: true,
        note: c.id === 'no_template' ? 'Nothing expected: a band here means contamination' : undefined,
      }))
      return { what: `the PCR · ${moduleSummary(m)}`, samples: [...samples, ...controls] }
    }

    // Gibson: what you would run is the pieces going in, as a check that each
    // one is the right length before they are joined.
    if (m.type !== 'gibson') return null
    const pieces = [m.vector, ...m.inserts].filter((k): k is string => !!k)
    const sized = pieces.map((key) => {
      const [moduleId] = key.split('#')
      const source = modules.find((x) => x.id === moduleId)
      return { name: source ? moduleSummary(source) : 'Piece', sizes: [] as number[] }
    })
    return { what: `the pieces going into ${moduleSummary(m)}`, samples: sized }
  }, [modules, analyses, rules, enzymes, plasmids, primers])
}

export interface GelSuggestion {
  percent: number
  covers: boolean
  ladderId?: string
  ladderName?: string
  minutes: number
  volts: number
  note: string
  tooClose: [number, number][]
  lanes: { sample: string; expected: string; ladder?: boolean; control?: boolean; note?: string }[]
}

/** The whole suggestion for a source: percentage, ladder, run and lanes. */
export function useGelSuggestion(source: LanePlanSource | null, rulesOverride?: Partial<{ voltsPerCm: number; tankCm: number; runCm: number; k: number }>): GelSuggestion | null {
  const ladders = useLadders()
  const rules = useCalcRules()
  return useMemo(() => {
    if (!source) return null
    const sizes = source.samples.flatMap((s) => s.sizes)
    const pct = suggestPercent(sizes)
    const ladder = suggestLadder(sizes, ladders)
    const gelRules = { ...rules.gel, ...rulesOverride }
    const run = runEstimate(pct.percent, gelRules)
    const lanes = planLanes(source, ladder?.name ?? 'Ladder').map((l) => ({
      sample: l.sample,
      expected: l.expected ?? expectedLabel(l.sizes),
      ladder: l.ladder,
      control: l.control,
      note: l.note,
    }))
    return {
      percent: pct.percent,
      covers: pct.covers,
      ladderId: ladder?.id,
      ladderName: ladder?.name,
      minutes: run.minutes,
      volts: run.volts,
      note: run.note,
      tooClose: unresolvable(sizes, ladder?.id),
      lanes,
    }
  }, [source, ladders, rules.gel, rulesOverride])
}

/**
 * What a gel's plan says, read-only (V2.25.0): the percentage, the ladder and
 * the run time, with the lanes under them. This is what the gel needs to show
 * once the protocol is locked — in an experiment and at the bench you cannot
 * change the plan, but you do need to know what to pour and how long to run
 * it, which the lane drawing alone never said.
 */
export function GelPlanSummary({ module: m, modules }: { module: GelModule; modules: Module[] | undefined }) {
  const source = useLaneSource(modules, m.analyses)
  const suggestion = useGelSuggestion(source, m.rules)
  if (!modules || !m.analyses || !suggestion || !source) return null
  return (
    <div className="gel-suggest read">
      <p>
        <span className="strong">{suggestion.percent} % agarose</span>
        {suggestion.ladderName && <span className="muted"> · {suggestion.ladderName}</span>}
        <span className="muted">
          {' '}
          · about {suggestion.minutes} min at {suggestion.volts} V
        </span>
      </p>
      <p className="hint">Worked out from {source.what}.</p>
      {!suggestion.covers && <p className="hint">No single percentage separates everything here; the fragments are too far apart in size for one gel.</p>}
      {suggestion.tooClose.map(([a, b]) => (
        <p className="hint" key={`${a}-${b}`}>
          {bpLabel(a)} and {bpLabel(b)} will run as one band on this gel.
        </p>
      ))}
      <ol className="lane-plan">
        {suggestion.lanes.map((l, i) => (
          <li key={`${l.sample}-${i}`} className={l.control ? 'control' : undefined}>
            <span className="num">{i + 1}</span>
            <span className="strong">{l.sample}</span>
            <span className="muted num">{l.expected || (l.ladder ? '' : 'nothing expected')}</span>
            {l.note && <span className="hint">{l.note}</span>}
          </li>
        ))}
      </ol>
    </div>
  )
}

/** The bar above a gel element: what it analyses, what that suggests, and one button. */
export function GelPlanBar({
  module: m,
  modules,
  gel,
  onChangeModule,
  onChange,
}: {
  module: GelModule
  modules: Module[] | undefined
  gel: GelData
  onChangeModule?: (m: GelModule) => void
  onChange: (g: GelData) => void
}) {
  const steps = analysableSteps(modules, m.id)
  const source = useLaneSource(modules, m.analyses)
  const suggestion = useGelSuggestion(source, m.rules)

  const planned = useMemo(
    () =>
      suggestion
        ? {
            ...gel,
            percent: `${suggestion.percent} %`,
            ladderId: suggestion.ladderId ?? gel.ladderId,
            lanes: suggestion.lanes.map((l) => ({
              ...newLane(l.sample, l.ladder),
              expected: l.expected || undefined,
              note: l.note,
            })),
          }
        : null,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [suggestion, gel.percent, gel.ladderId],
  )
  const apply = () => {
    if (planned) onChange(planned)
  }

  // With "keep in step" on, the plan is written into the lanes whenever it
  // changes. The lane ids are new each time, so the comparison is on what the
  // lanes say, not on the objects.
  const shape = (g: GelData) => JSON.stringify([g.percent, g.ladderId, g.lanes.map((l) => [l.sample, l.ladder, l.expected ?? '', l.note ?? ''])])
  const last = useRef('')
  useEffect(() => {
    if (!m.followSource || !planned) return
    const next = shape(planned)
    if (next === shape(gel) || next === last.current) return
    last.current = next
    onChange(planned)
  })

  if (!modules) return null

  return (
    <div className="gel-plan">
      <div className="field">
        <label htmlFor={`${m.id}-analyses`}>This gel analyses</label>
        <select
          id={`${m.id}-analyses`}
          className="input sm"
          value={m.analyses ?? ''}
          onChange={(e) => onChangeModule?.({ ...m, analyses: e.target.value || undefined })}
          disabled={!onChangeModule}
        >
          <option value="">Nothing in particular</option>
          {steps.map((s) => (
            <option key={s.id} value={s.id}>
              {moduleSummary(s)}
            </option>
          ))}
        </select>
        <p className="hint">
          {steps.length
            ? 'A PCR, digest or Gibson step before this one. The lanes, the percentage and the ladder follow from it.'
            : 'Add a PCR or digest step above this gel and it can lay the lanes out for you.'}
        </p>
        {!!m.analyses && onChangeModule && (
          <label className="check">
            <input type="checkbox" checked={!!m.followSource} onChange={(e) => onChangeModule({ ...m, followSource: e.target.checked })} />
            Keep the lanes in step with it
          </label>
        )}
      </div>
      {suggestion && source && (
        <div className="gel-suggest">
          <p>
            <span className="strong">{suggestion.percent} % agarose</span>
            {suggestion.ladderName && <span className="muted"> · {suggestion.ladderName}</span>}
            <span className="muted">
              {' '}
              · about {suggestion.minutes} min at {suggestion.volts} V
            </span>
          </p>
          <p className="hint">{suggestion.note}</p>
          {!suggestion.covers && <p className="hint">No single percentage separates everything here; the fragments are too far apart in size for one gel.</p>}
          {suggestion.tooClose.map(([a, b]) => (
            <p className="hint" key={`${a}-${b}`}>
              {bpLabel(a)} and {bpLabel(b)} will run as one band on this gel.
            </p>
          ))}
          <ol className="lane-plan">
            {suggestion.lanes.map((l, i) => (
              <li key={`${l.sample}-${i}`} className={l.control ? 'control' : undefined}>
                <span className="num">{i + 1}</span>
                <span className="strong">{l.sample}</span>
                <span className="muted num">{l.expected || (l.ladder ? '' : 'nothing expected')}</span>
              </li>
            ))}
          </ol>
          <div className="actions tight">
            <button className="btn sm" type="button" onClick={apply}>
              Put this plan in the lanes
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
