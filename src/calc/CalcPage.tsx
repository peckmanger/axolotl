import { useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { Empty, PageHead } from '../pages/Page'
import { CalcForm } from './CalcForm'
import { calcDef, CALCULATORS } from './index'
import { PolymerasesButton } from './Polymerases'
import { answerCalc, type CalcRequest } from './link'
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
  const navigate = useNavigate()
  const [sent, setSent] = useState(false)
  const def = id ? calcDef(id) : undefined
  const request: CalcRequest | null = params.get('for') ? { target: params.get('for')!, label: params.get('label') ?? 'the protocol step' } : null
  const saved = params.get('inputs')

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
    answerCalc(request.target, {
      calc: def.id,
      inputs: values,
      summary: result.summary,
      rows: result.rows.filter((r) => r.strong).map((r) => ({ label: r.label, value: r.value })),
      table: result.table,
      tables: result.tables,
      savedAt: new Date().toISOString(),
    })
    setSent(true)
    // Opened in its own tab from the Mac: close it again. Otherwise go back.
    setTimeout(() => (window.opener ? window.close() : navigate(-1)), 400)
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
        <CalcForm def={def} initial={initial}>
          {(result, values) =>
            request && (
              <div className="actions">
                <button className="btn primary" disabled={!!result.error || sent} onClick={() => hand(result, values)}>
                  {sent ? 'Sent ✓' : 'Use these numbers'}
                </button>
                <button className="btn" onClick={() => (window.opener ? window.close() : navigate(-1))}>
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
