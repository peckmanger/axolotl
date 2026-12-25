import { useContext } from 'react'
import { ReagentView } from '../reagents/ReagentStep'
import { formatDuration, moduleInfo, wellCounts, type Module, type ViewCtx } from '../domain/modules'
import { Markdown } from './markdown'
import { PlateGrid } from './PlateGrid'
import { CalcResultView } from '../calc/CalcModule'
import { TokenText } from './HashInput'
import { GelView } from '../gels/GelEditor'
import { ConditionsView, PerConditionView, ProtocolModules, useConditionsFor } from './Conditions'
import { DnaUsedView } from './DnaUsed'
import { GelPlanSummary } from '../gels/GelPlanBar'
import { SequencePreview } from '../dna/SequenceStep'
import { DigestView, GibsonView, PcrView } from '../dna/DnaSteps'
import { InstrumentView } from '../instruments/InstrumentStep'
import { MiceView } from '../mice/MiceStep'

/** Small coloured square marking a module type. */
export function TypeMark({ type }: { type: Module['type'] }) {
  return <span className="kmark" style={{ background: moduleInfo(type).colour }} aria-hidden="true" />
}

/**
 * How a module reads outside the builder: in a locked protocol, inside an
 * experiment, and at the bench.
 *
 * `ctx` says which of those it is (V2.25.0). The modules of the protocol come
 * from the surrounding context, so an element that is worked out from the
 * others — the DNA tools, a gel's lane plan — shows the real numbers wherever
 * it is read, instead of falling back to a summary with the volumes missing.
 */
export function ModuleView({ m, ctx = 'plan' }: { m: Module; ctx?: ViewCtx }) {
  const conds = useConditionsFor(m.id)
  const perArm = m.perCondition && conds && conds.arms.length > 0 ? <PerConditionView m={m} set={conds} /> : null
  return (
    <div className={`mview mview-${m.type}`}>
      {m.title && m.type !== 'day' && <h3 className="mtitle">{m.title}</h3>}
      {perArm ?? <ModuleBody m={m} ctx={ctx} />}
      {perArm && m.type === 'calculator' && m.note && <p className="muted">{m.note}</p>}
    </div>
  )
}

function ModuleBody({ m, ctx }: { m: Module; ctx: ViewCtx }) {
  const modules = useContext(ProtocolModules) ?? undefined
  switch (m.type) {
    case 'text':
      return m.body.trim() ? <Markdown text={m.body} /> : <p className="muted">Empty text</p>
    case 'checklist':
      return (
        <ul className="checklist">
          {m.items
            .filter((i) => i.trim())
            .map((it, i) => (
              <li key={i}>
                <span className="box" aria-hidden="true" />
                <TokenText text={it} />
              </li>
            ))}
        </ul>
      )
    case 'timer':
      return (
        <div className="timer-view">
          <span className="num big-num">{formatDuration(m.seconds)}</span>
          <span className="strong">{m.label}</span>
          {m.note && <span className="muted">{m.note}</span>}
        </div>
      )
    case 'table':
      return (
        <div className="table-wrap">
          <table className="tbl">
            <thead>
              <tr>
                {m.columns.map((c, i) => (
                  <th key={i}>{c}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {m.rows.map((r, i) => (
                <tr key={i}>
                  {m.columns.map((_, j) => (
                    <td key={j}>{r[j] ?? ''}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
          {m.editableAtRun && ctx !== 'run' && <p className="hint">Values can be filled in during the run.</p>}
        </div>
      )
    case 'plate': {
      const counts = wellCounts(m)
      return (
        <div className="plate-view">
          <PlateGrid plate={m} />
          <ul className="legend">
            {m.conditions.map((c) => (
              <li key={c.id}>
                <span className="kmark" style={{ background: c.colour }} />
                {c.name} <span className="muted num">· {counts[c.id] ?? 0} wells</span>
              </li>
            ))}
          </ul>
        </div>
      )
    }
    case 'reagent':
      return <ReagentView m={m} />
    case 'calculator':
      return (
        <div>
          <CalcResultView result={m.result} calc={m.calc} />
          {m.note && <p className="muted">{m.note}</p>}
        </div>
      )
    case 'equipment':
      return (
        <div>
          <span className="strong">{m.name || 'Equipment'}</span>{' '}
          {/* Booking a week ahead is a planning matter; at the bench the kit is either there or it is not. */}
          {ctx !== 'run' && (
            <span className="muted">
              · book {m.leadDays} day{m.leadDays === 1 ? '' : 's'} ahead
            </span>
          )}
          {m.note && <p className="muted">{m.note}</p>}
        </div>
      )
    case 'day':
      return <div className="day-view">{m.label || `Day ${m.day}`}</div>
    case 'callout':
      return (
        <div className={`callout callout-${m.tone}`}>
          <span className="eyebrow">{m.tone}</span>
          <Markdown text={m.body} />
        </div>
      )
    case 'incubation':
      return (
        <div className="incub-view">
          <span className="num big-num">{formatDuration(m.seconds)}</span>
          <span className="strong">
            {m.incubator || 'Incubator'}
            {m.temperature ? ` · ${m.temperature}` : ''}
          </span>
          {m.timer && <span className="tag live">Timer</span>}
          {m.note && <span className="muted">{m.note}</span>}
        </div>
      )
    case 'imaging':
      return (
        <div className="reagent-view">
          <span className="strong">{m.microscope || 'Microscope not chosen'}</span>
          {m.settings && <span className="num">{m.settings}</span>}
          {m.note && <span className="muted">{m.note}</span>}
        </div>
      )
    case 'gel':
      return (
        <div className="stack-s">
          <GelView gel={m.gel} title={m.title ? ' ' : undefined} />
          <GelPlanSummary module={m} modules={modules} />
        </div>
      )
    case 'dna_used':
      return <DnaUsedView m={m} modules={modules ?? []} />
    case 'sequence':
      return <SequencePreview m={m} compact />
    case 'pcr':
      return <PcrView m={m} modules={modules} ctx={ctx} />
    case 'digest':
      return <DigestView m={m} modules={modules} ctx={ctx} />
    case 'gibson':
      return <GibsonView m={m} modules={modules} ctx={ctx} />
    case 'instrument':
      return <InstrumentView m={m} />
    case 'mice':
      return <MiceView m={m} />
    case 'conditions':
      return <ConditionsView set={m.set} />
  }
}
