import { useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { Empty, PageHead } from '../pages/Page'
import { useCloseThisTab } from '../shell/tabs'
import { CalcForm } from './CalcForm'
import { calcDef, CALCULATORS } from './index'
import { PolymerasesButton } from './Polymerases'
import { answerCalc, plainCalcUrl, type CalcAnswer, type CalcRequest } from './link'
import { savedFrom } from './chain'
import { fits, valueFor, type NumberField } from './types'
import type { CalcResult, Values } from './types'

/** The list of calculators. */
export function CalcListPage() {
  return (
    <>
      <PageHead crumb="Calculators" title="Calculators" />
      <div className="page wide">
        <div className="calc-grid">
          {CALCULATORS.map((c) => (
            <Link key={c.id} to={`/calc/${c.id}`} className="calc-card">
              <strong>{c.label}</strong>
              <span>{c.blurb}</span>
            </Link>
          ))}
        </div>
        <p className="hint">Each one can also be added to a protocol: drop in a Calculator module, and the step shows the numbers you worked out.</p>
      </div>
    </>
  )
}

/** One calculator. With ?for=… it was opened from a protocol step and can hand the result back. */
export function CalcPage() {
  const { id } = useParams()
  const [params] = useSearchParams()
  const done = useCloseThisTab()
  const [sent, setSent] = useState(false)
  const def = id ? calcDef(id) : undefined
  const request: CalcRequest | null = params.get('for') ? { target: params.get('for')!, label: params.get('label') ?? 'the protocol step' } : null
  const saved = params.get('inputs')
  let locked: Record<string, string> | undefined
  try {
    locked = params.get('locked') ? (JSON.parse(decodeURIComponent(params.get('locked')!)) as Record<string, string>) : undefined
  } catch {
    locked = undefined
  }

  if (!def)
    return (
      <>
        <PageHead crumb="Calculators" title="Calculator not found" />
        <div className="page">
          <Empty title="No such calculator">
            <Link to="/calc" className="linkbtn">All calculators</Link>
          </Empty>
        </div>
      </>
    )

  let initial: Values | undefined
  try {
    initial = saved ? (JSON.parse(decodeURIComponent(saved)) as Values) : undefined
  } catch {
    initial = undefined
  }

  const hand = (result: CalcResult, values: Values) => {
    if (!request) return
    answerCalc(request.target, savedFrom(def, values, result) as unknown as CalcAnswer)
    setSent(true)
    // The step that asked is in another tab; hand the numbers over and close
    // this one, which lands you back on the step.
    setTimeout(done, 400)
  }

  return (
    <>
      <PageHead
        crumb={request ? `Calculator for ${request.label}` : 'Calculators'}
        title={def.label}
        actions={
          <>
            {def.id === 'pcr' && <PolymerasesButton />}
            {!request && (
              <Link className="btn" to="/calc">
                All calculators
              </Link>
            )}
          </>
        }
      />
      <div className="page wide">
        <p className="hint">{def.blurb}</p>
        <CalcForm key={`${def.id}:${saved ?? ''}`} def={def} initial={initial} locked={locked}>
          {(result, values) =>
            !request ? (
              <HandOn result={result} />
            ) : (
              <div className="actions">
                <button className="btn primary" disabled={!!result.error || sent} onClick={() => hand(result, values)}>
                  {sent ? 'Sent ✓' : 'Use these numbers'}
                </button>
                <button className="btn" onClick={done}>
                  Cancel
                </button>
                <span className="hint">The step will show this result; your inputs are kept so you can change them later.</span>
              </div>
            )
          }
        </CalcForm>
      </div>
    </>
  )
}

/**
 * On a calculator of its own: hand a result to another calculator, which
 * opens with that field filled in. In a protocol the builder does this with
 * a link that remembers itself.
 */
function HandOn({ result }: { result: CalcResult }) {
  const navigate = useNavigate()
  const outs = result.error ? [] : (result.outputs ?? [])
  const options = outs.flatMap((o) =>
    CALCULATORS.flatMap((c) =>
      c.fields.filter((f): f is NumberField => f.kind === 'number' && fits(o, f)).map((f) => ({ o, c, f, label: `${o.label} → ${c.label} · ${f.label}` })),
    ),
  )
  if (!options.length) return null
  return (
    <div className="field hand-on">
      <label htmlFor="hand-on">Use a result in another calculator</label>
      <select
        id="hand-on"
        className="input sm"
        value=""
        onChange={(e) => {
          const x = options[Number(e.target.value)]
          if (!x) return
          const { value, unit } = valueFor(x.o, x.f)
          navigate(plainCalcUrl(x.c.id, { [x.f.key]: value, [`${x.f.key}__unit`]: unit }))
        }}
      >
        <option value="">Choose…</option>
        {options.map((x, i) => (
          <option key={x.label} value={i}>
            {x.label}
          </option>
        ))}
      </select>
    </div>
  )
}
