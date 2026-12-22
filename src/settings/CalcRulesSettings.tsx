import { useState } from 'react'
import { RULE_SECTIONS, isChanged, resetRules, setRule, useCalcRules, type RuleGroup } from '../domain/calcRules'
import { calibrateK } from '../domain/gelPlan'

// Settings → Calculation rules (V2.23.0).
//
// Paul's standing rule is that an automatic behaviour ships with the setting
// that governs it. These are those settings: every number the melting
// temperature, the primer designer, the digest, the Gibson assembly and the
// gel planner use, with the maths written out in words above the boxes and
// the paper it comes from underneath.
//
// Nothing here is lab data, so it stays on this device, beside the
// polymerases, the ladders and the enzymes.

export function CalcRulesSettings() {
  const rules = useCalcRules()
  return (
    <div className="stack">
      <p>
        Every number the DNA tools and the gel planner work from. The defaults are the published ones; change them and every step, calculator and
        suggestion follows.
      </p>
      {RULE_SECTIONS.map((section) => (
        <section className="card" key={section.group}>
          <header className="card-head">
            <h3 className="h3">{section.title}</h3>
            {isChanged(section.group) && (
              <button className="btn sm" onClick={() => resetRules(section.group)}>
                Back to the defaults
              </button>
            )}
          </header>
          <ul className="maths">
            {section.maths.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
          <p className="hint">{section.reference}</p>
          <div className="rule-grid">
            {section.fields.map((f) => {
              const value = (rules[f.group] as unknown as Record<string, number>)[f.key]
              return (
                <label className="field inline" key={`${f.group}-${f.key}`}>
                  <span>
                    {f.label}
                    {/* keepcase: the stylesheet upper-cases labels, and µ upper-cases to M. */}
                    {f.unit ? <span className="keepcase"> ({f.unit})</span> : ''}
                  </span>
                  <input
                    className="input sm num"
                    type="number"
                    step={f.step ?? 1}
                    value={value}
                    onChange={(e) => setRule(f.group, f.key, e.target.value === '' ? null : Number(e.target.value))}
                  />
                  {f.hint && <span className="hint">{f.hint}</span>}
                </label>
              )
            })}
          </div>
          {section.group === 'gel' && <CalibrateK />}
        </section>
      ))}
    </div>
  )
}

/** k from one real gel: the only number here that is better measured than looked up. */
function CalibrateK() {
  const [cm, setCm] = useState('')
  const [minutes, setMinutes] = useState('')
  const [percent, setPercent] = useState('1')
  const rules = useCalcRules()
  const k = calibrateK(Number(cm), Number(minutes), Number(percent), rules.gel.voltsPerCm)
  const group: RuleGroup = 'gel'
  return (
    <div className="calibrate">
      <p className="eyebrow">Calibrate k from a gel you have run</p>
      <div className="grid-three">
        <label className="field inline">
          <span>The front went (cm)</span>
          <input className="input sm num" type="number" step={0.5} value={cm} onChange={(e) => setCm(e.target.value)} />
        </label>
        <label className="field inline">
          <span>in (min)</span>
          <input className="input sm num" type="number" step={5} value={minutes} onChange={(e) => setMinutes(e.target.value)} />
        </label>
        <label className="field inline">
          <span>at (%)</span>
          <input className="input sm num" type="number" step={0.1} value={percent} onChange={(e) => setPercent(e.target.value)} />
        </label>
      </div>
      {k === null ? (
        <p className="hint">Fill all three in, measured at {rules.gel.voltsPerCm} V/cm, and this works k out.</p>
      ) : (
        <div className="actions tight">
          <span className="num strong">k = {k}</span>
          <button className="btn sm" onClick={() => setRule(group, 'k', k)} disabled={k === rules.gel.k}>
            Use this k
          </button>
        </div>
      )}
    </div>
  )
}
