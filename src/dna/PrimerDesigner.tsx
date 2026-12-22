import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { bpLabel, cleanSequence, gcPercent, reverseComplement } from '../domain/enzymes'
import { designPrimers, penaltyReasons, type PrimerPair } from '../domain/primerDesign'
import { TM_METHODS, melting, thermodynamics, type TmMethod } from '../domain/tm'
import { useCalcRules } from '../domain/calcRules'
import { newPrimer, primerRow, plasmidLength, sortedFeatures } from '../domain/plasmids'
import { useAction } from '../lib/useAction'
import { PageHead } from '../pages/Page'
import { Tabs } from '../shell/SidePanel'
import { useCanWrite, useStorage } from '../storage/StorageProvider'
import { usePlasmids } from '../plasmids/PlasmidsPages'

// The primer designer and the melting-temperature calculator (V2.23.0).
//
// The designer does plain amplification only, which is what Paul asked for:
// pick a template, say what has to end up inside the product, and it ranks
// the pairs that would do it. Gibson overhangs and restriction sites are a
// Phase 3 idea, deliberately left out rather than half-built.
//
// Everything it is doing is on the page: the rules it applied, the penalty
// behind each ranking, and whether a primer would also prime somewhere else
// on this very template.

type Tab = 'design' | 'tm'

/**
 * A base number as the user types it: an empty box reads as nothing rather
 * than snapping back to 1 (so it can be cleared and retyped), and nothing can
 * be set past the end of the template.
 */
function baseNumber(text: string, limit: number): number {
  const n = Math.floor(Number(text))
  if (!Number.isFinite(n) || n <= 0) return 0
  return limit ? Math.min(n, limit) : n
}

export function PrimerDesignerPage() {
  const [tab, setTab] = useState<Tab>('design')
  return (
    <>
      <PageHead crumb="DNA" title="Primer designer" />
      <Tabs<Tab>
        tabs={[
          { id: 'design', label: 'Design a pair' },
          { id: 'tm', label: 'Melting temperature' },
        ]}
        value={tab}
        onChange={setTab}
      />
      <div className="page wide">{tab === 'design' ? <Designer /> : <TmCalculator />}</div>
    </>
  )
}

function Designer() {
  const plasmids = usePlasmids()
  const rules = useCalcRules()
  const { storage } = useStorage()
  const { canWrite } = useCanWrite('primers')
  const { busy, error, run } = useAction()
  const [plasmidId, setPlasmidId] = useState('')
  const [pasted, setPasted] = useState('')
  const [circular, setCircular] = useState(true)
  const [from, setFrom] = useState(1)
  const [to, setTo] = useState(500)
  const [saved, setSaved] = useState<string[]>([])

  const plasmid = plasmids.find((p) => p.id === plasmidId)
  const template = plasmid ? cleanSequence(plasmid.sequence ?? '') : cleanSequence(pasted)
  const isCircular = plasmid ? plasmid.circular : circular
  const features = plasmid ? sortedFeatures(plasmid) : []

  const result = useMemo(
    () =>
      template.length > 50
        ? designPrimers({ template, circular: isCircular, targetFrom: from, targetTo: to, rules: rules.design, conditions: rules.tm, take: 5 })
        : null,
    [template, isCircular, from, to, rules],
  )

  const save = (p: PrimerPair, which: 'forward' | 'reverse', name: string) =>
    run(async () => {
      const c = which === 'forward' ? p.forward : p.reverse
      const primer = {
        ...newPrimer(name),
        sequence: c.sequence,
        tm: Number(c.tm.toFixed(1)),
        purpose: 'pcr' as const,
        notes: `Designed on ${plasmid?.name ?? 'a pasted sequence'} · ${c.length} bases, ${c.gc.toFixed(0)} % GC, product ${bpLabel(p.productBp)}`,
      }
      await storage.save('primers', primerRow(primer))
      setSaved((s) => [...s, `${which}-${c.sequence}`])
    })

  return (
    <div className="stack">
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <div className="card">
        <div className="field">
          <label htmlFor="design-plasmid">Template</label>
          <select
            id="design-plasmid"
            className="input sm"
            value={plasmidId}
            onChange={(e) => {
              setPlasmidId(e.target.value)
              const p = plasmids.find((x) => x.id === e.target.value)
              if (p) {
                setFrom(1)
                setTo(Math.min(500, plasmidLength(p)))
              }
            }}
          >
            <option value="">A sequence I paste in</option>
            {plasmids.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name} · {bpLabel(plasmidLength(p))}
              </option>
            ))}
          </select>
        </div>
        {!plasmid && (
          <>
            <div className="field">
              <label htmlFor="design-seq">Sequence</label>
              <textarea id="design-seq" className="input mono" rows={4} value={pasted} onChange={(e) => setPasted(e.target.value)} placeholder="ATGC…" />
            </div>
            <label className="check">
              <input type="checkbox" checked={circular} onChange={(e) => setCircular(e.target.checked)} />
              Circular
            </label>
          </>
        )}
        {!!features.length && (
          <div className="field">
            <label htmlFor="design-feature">Amplify a feature</label>
            <select
              id="design-feature"
              className="input sm"
              value=""
              onChange={(e) => {
                const f = features.find((x) => x.id === e.target.value)
                if (f) {
                  setFrom(f.start)
                  setTo(f.end)
                }
              }}
            >
              <option value="">Pick one to fill the range…</option>
              {features.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.name} · {f.start}–{f.end}
                </option>
              ))}
            </select>
          </div>
        )}
        <div className="grid-two">
          <div className="field">
            <label htmlFor="design-from">Target from</label>
            <input id="design-from" className="input sm num" type="number" min={1} max={template.length || undefined} value={from || ''} onChange={(e) => setFrom(baseNumber(e.target.value, template.length))} />
          </div>
          <div className="field">
            <label htmlFor="design-to">to</label>
            <input id="design-to" aria-label="Target to" className="input sm num" type="number" min={1} max={template.length || undefined} value={to || ''} onChange={(e) => setTo(baseNumber(e.target.value, template.length))} />
          </div>
        </div>
        <p className="hint">
          Everything between those two bases ends up inside the product. Primers are looked for in the 400 bases either side.{' '}
          {template.length ? `This template is ${bpLabel(template.length)}.` : 'No template yet.'}
        </p>
        <p className="hint">
          Rules: {rules.design.minLength}–{rules.design.maxLength} bases, Tm {rules.design.minTm}–{rules.design.maxTm} °C, GC {rules.design.minGc}–
          {rules.design.maxGc} %, product {rules.design.productMin}–{rules.design.productMax} bp.{' '}
          <Link to="/settings/calculations">Change them in Settings</Link>.
        </p>
      </div>

      {!result ? (
        <p className="muted">Paste a sequence, or pick a plasmid, and the pairs appear here.</p>
      ) : !result.pairs.length ? (
        <div className="card">
          <p className="strong">No pair fits.</p>
          <p>{result.note}</p>
          <p className="hint">
            Candidates found: {result.forwardCount} forward, {result.reverseCount} reverse. Thrown out for Tm {result.rejected.tm}, for GC{' '}
            {result.rejected.gc}, for a run of one base {result.rejected.polyX}, for the GC clamp {result.rejected.clamp}, for folding back on itself{' '}
            {result.rejected.self3}.
          </p>
        </div>
      ) : (
        <ol className="pair-list">
          {result.pairs.map((p, i) => (
            <li key={`${p.forward.sequence}-${p.reverse.sequence}`} className="card">
              <div className="pair-head">
                <span className="strong">
                  Pair {i + 1} · {bpLabel(p.productBp)} product
                </span>
                <span className="muted num">penalty {p.penalty.toFixed(2)}</span>
              </div>
              <div className="table-wrap">
                <table className="tbl">
                  <thead>
                    <tr>
                      <th />
                      <th>Sequence (5′→3′)</th>
                      <th className="num">Length</th>
                      <th className="num">Tm</th>
                      <th className="num">GC</th>
                      <th className="num">Other sites</th>
                      {canWrite && <th />}
                    </tr>
                  </thead>
                  <tbody>
                    {(['forward', 'reverse'] as const).map((which) => {
                      const c = which === 'forward' ? p.forward : p.reverse
                      const done = saved.includes(`${which}-${c.sequence}`)
                      return (
                        <tr key={which}>
                          <td>{which === 'forward' ? 'Forward' : 'Reverse'}</td>
                          <td className="mono">{c.sequence}</td>
                          <td className="num">{c.length}</td>
                          <td className="num">{c.tm.toFixed(1)} °C</td>
                          <td className="num">{c.gc.toFixed(0)} %</td>
                          <td className="num">{c.misprimes || '—'}</td>
                          {canWrite && (
                            <td>
                              <button
                                className="btn sm"
                                disabled={busy || done}
                                onClick={() => void save(p, which, `${plasmid?.name ?? 'Primer'} ${from}-${to} ${which === 'forward' ? 'F' : 'R'}`)}
                              >
                                {done ? 'Saved' : 'Save to repository'}
                              </button>
                            </td>
                          )}
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
              <p className="muted">
                Anneal at {(Math.min(p.forward.tm, p.reverse.tm) + 3).toFixed(1)} °C with a proofreading enzyme (Q5, Phusion), or{' '}
                {(Math.min(p.forward.tm, p.reverse.tm) - 5).toFixed(1)} °C with Taq. The two melting temperatures differ by {p.tmDiff.toFixed(1)} °C.
              </p>
              {penaltyReasons(p, result.rules).map((r) => (
                <p className="hint" key={r}>
                  {r}
                </p>
              ))}
              {p.warnings.map((w) => (
                <p className="hint warn" key={w}>
                  {w}
                </p>
              ))}
            </li>
          ))}
        </ol>
      )}
    </div>
  )
}

/** The melting temperature of one oligo, by all three methods, with the workings. */
function TmCalculator() {
  const rules = useCalcRules()
  const [sequence, setSequence] = useState('')
  const [method, setMethod] = useState<TmMethod>('nn')
  const seq = cleanSequence(sequence)
  const results = TM_METHODS.map((m) => ({ ...m, result: melting(seq, m.id, rules.tm) }))
  const thermo = thermodynamics(seq)
  const chosen = results.find((r) => r.id === method)?.result

  return (
    <div className="stack">
      <div className="card">
        <div className="field">
          <label htmlFor="tm-seq">Oligo</label>
          <textarea id="tm-seq" className="input mono" rows={2} value={sequence} onChange={(e) => setSequence(e.target.value)} placeholder="ACGTTGCAGTCCTACGATGG" />
          {!!seq.length && (
            <p className="hint">
              {seq.length} bases · {gcPercent(seq).toFixed(0)} % GC · other strand {reverseComplement(seq)}
            </p>
          )}
        </div>
        <div className="field">
          <label htmlFor="tm-method">Method shown first</label>
          <select id="tm-method" className="input sm" value={method} onChange={(e) => setMethod(e.target.value as TmMethod)}>
            {TM_METHODS.map((m) => (
              <option key={m.id} value={m.id}>
                {m.label}
              </option>
            ))}
          </select>
        </div>
        <p className="hint">
          In {rules.tm.monovalentMm} mM monovalent salt, {rules.tm.magnesiumMm} mM Mg²⁺, {rules.tm.dntpMm} mM dNTPs, at {rules.tm.primerUm} µM primer.{' '}
          <Link to="/settings/calculations">Change the conditions</Link>.
        </p>
      </div>

      {seq.length < 8 ? (
        <p className="muted">Eight bases or more, A C G T only.</p>
      ) : !chosen ? (
        <p className="muted">That sequence has a base other than A, C, G or T, so it has no defined melting temperature.</p>
      ) : (
        <>
          <div className="card">
            <p className="big-num num">{chosen.tm.toFixed(1)} °C</p>
            <p className="muted">{TM_METHODS.find((m) => m.id === method)?.hint}</p>
            {chosen.notes.map((n) => (
              <p className="hint warn" key={n}>
                {n}
              </p>
            ))}
            {chosen.salt === 'magnesium' && <p className="hint">Free Mg²⁺ after the dNTPs take their share: {chosen.freeMgMm.toFixed(2)} mM.</p>}
          </div>
          <div className="table-wrap">
            <table className="tbl">
              <thead>
                <tr>
                  <th>Method</th>
                  <th className="num">Tm</th>
                  <th>What it is</th>
                </tr>
              </thead>
              <tbody>
                {results.map((r) => (
                  <tr key={r.id}>
                    <td>{r.label}</td>
                    <td className="num">{r.result ? `${r.result.tm.toFixed(1)} °C` : '—'}</td>
                    <td className="muted">{r.hint}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {thermo && (
            <div className="card">
              <p className="eyebrow">The workings</p>
              <dl className="kv">
                <div>
                  <dt>ΔH</dt>
                  <dd className="num">{thermo.dh.toFixed(1)} kcal/mol</dd>
                </div>
                <div>
                  <dt>ΔS</dt>
                  <dd className="num">{thermo.ds.toFixed(1)} cal/(mol·K)</dd>
                </div>
                <div>
                  <dt>ΔG°37</dt>
                  <dd className="num">{thermo.dg37.toFixed(2)} kcal/mol</dd>
                </div>
              </dl>
              <p className="hint">
                Added up over each neighbouring pair of bases from SantaLucia&rsquo;s 1998 unified parameters, with an initiation term for each end.
              </p>
            </div>
          )}
        </>
      )}
    </div>
  )
}
