import { CALC_KINDS, type CalculatorModule, type Module } from '../domain/modules'
import { calcDef } from '../calc'
import { countField, targetsFor } from '../calc/chain'
import { conditionsFor, reactionCount } from '../domain/conditions'
import { chainSettings, useChainSettings } from '../domain/chainRules'
import type { NumberField } from '../calc/types'

// In the builder, under a calculator step: what it takes from earlier
// calculators, what it can hand on to later ones, and how it follows the
// conditions (V2.2.0).

type Change = (m: Module) => void

const nameOf = (m: CalculatorModule, modules: Module[]) => {
  const label = CALC_KINDS.find((c) => c.id === m.calc)?.label ?? 'Calculator'
  const n = modules.filter((x) => x.type === 'calculator').findIndex((x) => x.id === m.id) + 1
  return `${m.title?.trim() || label}${n > 0 ? ` (calculator ${n})` : ''}`
}

/** Fields the calculator tab should show as taken from elsewhere, with where from. */
export function lockedFields(m: CalculatorModule, modules: Module[]): Record<string, string> {
  const out: Record<string, string> = {}
  for (const [key, link] of Object.entries(m.links ?? {})) {
    const from = modules.find((x) => x.id === link.module)
    if (from?.type === 'calculator') out[key] = `From ${nameOf(from, modules)}`
  }
  const conds = conditionsFor(modules, m.id)
  const count = countField(calcDef(m.calc))
  if (conds && count && chainSettings().countFromConditions && m.countFromConditions !== false) out[count.key] = `From the conditions: ${conds.arms.length} × ${conds.replicates}`
  if (m.perCondition && m.armField) out[m.armField.field] = 'Per condition: each arm has its own'
  return out
}

export function CalcChain({ m, modules, onChange, onChangeOther, fid }: { m: CalculatorModule; modules: Module[]; onChange: Change; onChangeOther?: Change; fid: (k: string) => string }) {
  const rules = useChainSettings()
  const def = calcDef(m.calc)
  const conds = conditionsFor(modules, m.id)
  const count = countField(def)
  const links = Object.entries(m.links ?? {})
  const outputs = m.result?.outputs ?? []
  const numberFields = (def?.fields ?? []).filter((f): f is NumberField => f.kind === 'number' && !!f.units)
  const unlink = (key: string) => {
    const next = { ...(m.links ?? {}) }
    delete next[key]
    onChange({ ...m, links: Object.keys(next).length ? next : undefined })
  }
  const sendable = onChangeOther ? outputs.map((o) => ({ o, targets: targetsFor(modules, m.id, o) })).filter((x) => x.targets.length) : []
  if (!links.length && !sendable.length && !(conds && (count || m.perCondition))) return null

  return (
    <div className="calc-chain stack-s">
      {links.map(([key, link]) => {
        const from = modules.find((x) => x.id === link.module)
        const field = def?.fields.find((f) => f.key === key)
        const o = from?.type === 'calculator' ? from.result?.outputs?.find((x) => x.key === link.output) : undefined
        return (
          <div key={key} className="chain-link">
            <span className="chain-mark" aria-hidden="true">
              ←
            </span>
            <span className="grow">
              <strong className="keepcase">{field?.label ?? key}</strong> from {from?.type === 'calculator' ? nameOf(from, modules) : 'a step that is gone'}
              {o ? ` · ${o.label}` : ''}
              {!rules.reflow && <span className="muted"> · not updated automatically (Settings → Protocol editor)</span>}
            </span>
            <button type="button" className="linkbtn" onClick={() => unlink(key)}>
              Unlink
            </button>
          </div>
        )
      })}

      {sendable.map(({ o, targets }) => (
        <div key={o.key} className="chain-send">
          <label htmlFor={fid(`send-${o.key}`)} className="keepcase">
            Use {o.label.toLowerCase()} in
          </label>
          <select
            id={fid(`send-${o.key}`)}
            className="input sm"
            value=""
            onChange={(e) => {
              const t = targets[Number(e.target.value)]
              if (t) onChangeOther!({ ...t.module, links: { ...(t.module.links ?? {}), [t.field.key]: { module: m.id, output: o.key } } })
            }}
          >
            <option value="">a later calculator…</option>
            {targets.map((t, i) => (
              <option key={`${t.module.id}-${t.field.key}`} value={i} disabled={t.module.links?.[t.field.key]?.module === m.id}>
                {nameOf(t.module, modules)} · {t.field.label}
              </option>
            ))}
          </select>
        </div>
      ))}

      {conds && count && (
        <label className="check">
          <input
            type="checkbox"
            checked={rules.countFromConditions && m.countFromConditions !== false}
            disabled={!rules.countFromConditions}
            onChange={(e) => onChange({ ...m, countFromConditions: e.target.checked ? undefined : false })}
          />
          <span className="keepcase">
            {count.label} from the conditions: {conds.arms.length} × {conds.replicates} = {reactionCount(conds)}
          </span>
        </label>
      )}

      {conds && m.perCondition && (
        <div className="row-fields">
          <div className="field">
            <label htmlFor={fid('arm-field')}>Each condition sets</label>
            <select
              id={fid('arm-field')}
              className="input sm"
              value={m.armField?.field ?? ''}
              onChange={(e) => onChange({ ...m, armField: e.target.value ? { field: e.target.value, variable: m.armField?.variable ?? conds.variables[0]?.id ?? '' } : undefined })}
            >
              <option value="">Choose a field…</option>
              {numberFields.map((f) => (
                <option key={f.key} value={f.key}>
                  {f.label}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label htmlFor={fid('arm-var')}>From</label>
            <select
              id={fid('arm-var')}
              className="input sm"
              value={m.armField?.variable ?? ''}
              disabled={!m.armField}
              onChange={(e) => m.armField && onChange({ ...m, armField: { ...m.armField, variable: e.target.value } })}
            >
              {conds.variables.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.name}
                  {v.unit ? ` (${v.unit})` : ''}
                </option>
              ))}
            </select>
          </div>
        </div>
      )}
    </div>
  )
}
