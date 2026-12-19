import { createContext, useContext } from 'react'
import { armDescription, armLetter, conditionsFor, reactionCount, removeArm, withVehicle, type ConditionSet, type ConditionVariable } from '../domain/conditions'
import { useChainSettings } from '../domain/chainRules'
import type { CalcSaved, Module } from '../domain/modules'
import { textForArm } from '../domain/conditions'
import { Markdown } from './markdown'

// The Conditions element and the per-condition columns (V2.2.0).

/** The whole protocol, for a step that needs to know the conditions above it. */
export const ProtocolModules = createContext<Module[] | null>(null)

/** The conditions that apply to a module, from the protocol around it. */
export function useConditionsFor(moduleId: string): ConditionSet | null {
  const modules = useContext(ProtocolModules)
  return modules ? conditionsFor(modules, moduleId) : null
}

const newId = () => crypto.randomUUID()

/** Editing the arms: variables across the top, one row per arm. */
export function ConditionsEditor({ set, onChange, fid }: { set: ConditionSet; onChange: (s: ConditionSet) => void; fid: (k: string) => string }) {
  const rules = useChainSettings()
  const put = (next: ConditionSet) => onChange(withVehicle(next, rules.suggestVehicle))
  const setVar = (id: string, patch: Partial<ConditionVariable>) => put({ ...set, variables: set.variables.map((v) => (v.id === id ? { ...v, ...patch } : v)) })
  return (
    <div className="stack-s conditions-editor">
      <div className="table-wrap">
        <table className="tbl edit">
          <thead>
            <tr>
              <th className="tight" />
              <th>Condition</th>
              {set.variables.map((v) => (
                <th key={v.id}>
                  <div className="cond-var">
                    <input aria-label="Variable name" value={v.name} onChange={(e) => setVar(v.id, { name: e.target.value })} />
                    <select aria-label={`${v.name} kind`} value={v.kind} onChange={(e) => setVar(v.id, { kind: e.target.value as ConditionVariable['kind'] })}>
                      <option value="number">Number</option>
                      <option value="text">Text</option>
                    </select>
                    {v.kind === 'number' && <input aria-label={`${v.name} unit`} className="cond-unit" placeholder="unit" value={v.unit ?? ''} onChange={(e) => setVar(v.id, { unit: e.target.value || undefined })} />}
                    {set.variables.length > 1 && (
                      <button type="button" className="iconbtn" aria-label={`Remove ${v.name}`} onClick={() => put({ ...set, variables: set.variables.filter((x) => x.id !== v.id) })}>
                        ×
                      </button>
                    )}
                  </div>
                </th>
              ))}
              <th className="tight">
                <button
                  type="button"
                  className="iconbtn"
                  aria-label="Add a variable"
                  title="Add a variable, e.g. a time point"
                  onClick={() => put({ ...set, variables: [...set.variables, { id: newId(), name: set.variables.length ? 'Time' : 'Concentration', kind: 'number', unit: set.variables.length ? 'h' : 'µM' }] })}
                >
                  +
                </button>
              </th>
            </tr>
          </thead>
          <tbody>
            {set.arms.map((a, i) => (
              <tr key={a.id}>
                <td className="num tight">{armLetter(i)}</td>
                <td>
                  <input aria-label={`Name of condition ${armLetter(i)}`} value={a.name} onChange={(e) => put({ ...set, arms: set.arms.map((x) => (x.id === a.id ? { ...x, name: e.target.value } : x)) })} />
                  {a.control && <span className="tag idle">{a.control === 'vehicle' ? 'Vehicle control' : `${a.control} control`}</span>}
                </td>
                {set.variables.map((v) => (
                  <td key={v.id}>
                    <input
                      aria-label={`${v.name} for ${a.name || armLetter(i)}`}
                      className={v.kind === 'number' ? 'num' : undefined}
                      inputMode={v.kind === 'number' ? 'decimal' : undefined}
                      value={a.values[v.id] ?? ''}
                      onChange={(e) => put({ ...set, arms: set.arms.map((x) => (x.id === a.id ? { ...x, values: { ...x.values, [v.id]: e.target.value } } : x)) })}
                    />
                  </td>
                ))}
                <td className="tight">
                  <button type="button" className="iconbtn" aria-label={`Remove ${a.name || `condition ${armLetter(i)}`}`} disabled={set.arms.length <= 1} onClick={() => put(removeArm(set, a.id))}>
                    ×
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="actions tight">
        <button type="button" className="btn sm" onClick={() => put({ ...set, arms: [...set.arms, { id: newId(), name: `Condition ${set.arms.length + 1}`, values: {} }] })}>
          Add a condition
        </button>
      </div>
      <div className="row-fields">
        <div className="field">
          <label htmlFor={fid('reps')}>Replicates of each</label>
          <input id={fid('reps')} className="input sm num" type="number" min={1} max={96} value={set.replicates} onChange={(e) => put({ ...set, replicates: Math.max(1, Math.min(96, Math.floor(Number(e.target.value) || 1))) })} />
        </div>
        <div className="field">
          <label htmlFor={fid('vehicle')}>Dissolved in (vehicle)</label>
          <input id={fid('vehicle')} className="input sm" placeholder="e.g. DMSO" value={set.vehicle ?? ''} onChange={(e) => put({ ...set, vehicle: e.target.value || undefined })} />
        </div>
      </div>
      <p className="hint">
        {reactionCount(set)} in all ({set.arms.length} × {set.replicates}).{' '}
        {rules.suggestVehicle ? 'Naming a vehicle adds a vehicle control arm; remove it if you do not want one.' : 'Vehicle arms are not suggested (Settings → Protocol editor).'} Mark any step below as per condition and it reads as one
        column per arm. In a step's text, {'{Concentration}'} becomes each arm's value, and Tube 3 becomes 3a, 3b, 3c.
      </p>
    </div>
  )
}

/** The arms as a table, for a locked protocol and a run. */
export function ConditionsView({ set }: { set: ConditionSet }) {
  return (
    <div className="table-wrap">
      <table className="tbl">
        <thead>
          <tr>
            <th className="tight" />
            <th>Condition</th>
            {set.variables.map((v) => (
              <th key={v.id} className="keepcase">
                {v.name}
                {v.unit ? ` (${v.unit})` : ''}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {set.arms.map((a, i) => (
            <tr key={a.id}>
              <td className="num tight strong">{armLetter(i)}</td>
              <td>
                {a.name}
                {a.control && <span className="muted"> · {a.control === 'vehicle' ? 'vehicle control' : `${a.control} control`}</span>}
              </td>
              {set.variables.map((v) => (
                <td key={v.id} className={v.kind === 'number' ? 'num' : undefined}>
                  {a.values[v.id] ?? ''}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      {set.replicates > 1 && <p className="hint">{set.replicates} replicates of each, {reactionCount(set)} in all.</p>}
    </div>
  )
}

/**
 * A step done per condition: one column per arm, so you read across to
 * pipette. Text takes each arm's values and tube letters; a calculator shows
 * each arm's numbers.
 */
export function PerConditionView({ m, set }: { m: Module; set: ConditionSet }) {
  const heads = set.arms.map((a, i) => (
    <th key={a.id}>
      <span className="num">{armLetter(i)}</span> · {a.name}
      <span className="cond-desc">{armDescription(set, a)}</span>
    </th>
  ))
  if (m.type === 'text' || m.type === 'callout')
    return (
      <div className="table-wrap per-cond">
        <table className="tbl">
          <thead>
            <tr>{heads}</tr>
          </thead>
          <tbody>
            <tr>
              {set.arms.map((a, i) => (
                <td key={a.id}>
                  <Markdown text={textForArm(m.body, set, i)} />
                </td>
              ))}
            </tr>
          </tbody>
        </table>
      </div>
    )
  if (m.type === 'checklist')
    return (
      <div className="table-wrap per-cond">
        <table className="tbl">
          <thead>
            <tr>{heads}</tr>
          </thead>
          <tbody>
            {m.items
              .filter((t) => t.trim())
              .map((t, r) => (
                <tr key={r}>
                  {set.arms.map((a, i) => (
                    <td key={a.id}>
                      <Markdown text={textForArm(t, set, i)} />
                    </td>
                  ))}
                </tr>
              ))}
          </tbody>
        </table>
      </div>
    )
  if (m.type === 'calculator') {
    const results = set.arms.map((a) => m.armResults?.[a.id])
    const labels = [...new Set(results.flatMap((r: CalcSaved | undefined) => r?.rows.map((x) => x.label) ?? []))]
    return (
      <div className="table-wrap per-cond">
        <table className="tbl">
          <thead>
            <tr>
              <th />
              {heads}
            </tr>
          </thead>
          <tbody>
            {labels.map((l) => (
              <tr key={l}>
                <th scope="row" className="keepcase">
                  {l}
                </th>
                {results.map((r, i) => (
                  <td key={set.arms[i].id} className="num strong">
                    {r?.rows.find((x) => x.label === l)?.value ?? '—'}
                  </td>
                ))}
              </tr>
            ))}
            <tr>
              <th scope="row">Result</th>
              {results.map((r, i) => (
                <td key={set.arms[i].id} className="cond-sum">
                  {r?.summary ?? 'Not worked out yet'}
                </td>
              ))}
            </tr>
          </tbody>
        </table>
      </div>
    )
  }
  return null
}
