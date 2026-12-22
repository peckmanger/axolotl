import { useEffect, useMemo, useState } from 'react'
import { bpLabel, type Fragment } from '../domain/enzymes'
import {
  PCR_CONTROLS,
  digestControls,
  digestPlan,
  fragmentKey,
  fragmentLabel,
  gibsonPlan,
  pcrPlan,
  pmolOf,
  type DnaProduct,
  type GibsonPiece,
  type PcrControl,
} from '../domain/dnaPlans'
import { useCalcRules } from '../domain/calcRules'
import { formatDuration, type DigestModule, type DnaSaved, type GibsonModule, type Module, type PcrModule, type ViewCtx } from '../domain/modules'
import { polymerase, usePolymerases } from '../calc/polymerases'
import { useEnzymes } from '../plasmids/useEnzymes'
import { EnzymePicker } from './EnzymePicker'
import { usePrimers } from '../plasmids/PlasmidsPages'
import { useOpenTab } from '../shell/tabs'
import { entryForPlasmid, PlasmidSearch } from '../protocols/DnaUsed'
import { productsBefore, sequenceModules, useDnaProducts, usePrimerSequence, useTemplateFor } from './useDna'

// The three DNA tools in a protocol (V2.22.0). Each one points at a sequence
// element, works out what it would give, and keeps that answer on the module
// so the phone, the print-out and the eLN export can read it.
//
// Two rules hold across all three:
//
//   * The answer is always shown with its workings — the fragment lengths, the
//     volumes, the picomoles — rather than only a verdict.
//   * Controls are suggested, ticked, and listed as reactions of their own, so
//     the gel lane plan in V2.24.0 lays them out beside the samples.

const num = (v: string, fallback: number) => {
  const n = Number(v)
  return Number.isFinite(n) ? n : fallback
}
const ul = (v: number) => `${v.toFixed(v < 10 ? 1 : 0)} µL`
const tmText = (t: number | null) => (t === null ? '—' : `${t.toFixed(1)} °C`)

/** Writes the snapshot onto the module when, and only when, it has changed. */
function useSaved(m: { saved?: DnaSaved }, next: Omit<DnaSaved, 'savedAt'>, onChange: ((saved: DnaSaved) => void) | undefined) {
  const key = JSON.stringify(next)
  useEffect(() => {
    if (!onChange) return
    const { savedAt: _old, ...was } = m.saved ?? { savedAt: '' }
    if (JSON.stringify(was) === key) return
    onChange({ ...(JSON.parse(key) as Omit<DnaSaved, 'savedAt'>), savedAt: new Date().toISOString() })
    // The module is the thing being written, so it cannot be a dependency.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, onChange])
}

/**
 * The "which sequence?" dropdown every DNA tool starts with.
 *
 * It offers what the "Plasmids/DNA used in this protocol" section lists
 * (V2.25.0). The whole repository can still be searched from here, and
 * anything picked that way is added to that section, so the top of the
 * protocol always says what the protocol uses.
 */
function TemplatePicker({
  id,
  modules,
  value,
  onChange,
  onAddModule,
}: {
  id: string
  modules: Module[] | undefined
  value: string | undefined
  onChange: (id: string | undefined) => void
  onAddModule?: (m: Module) => void
}) {
  const options = sequenceModules(modules ?? [])
  const [searching, setSearching] = useState(false)
  return (
    <div className="field">
      <label htmlFor={id}>Sequence</label>
      <select id={id} className="input sm" value={value ?? ''} onChange={(e) => onChange(e.target.value || undefined)}>
        <option value="">Nothing chosen</option>
        {options.map((s, i) => (
          <option key={s.id} value={s.id}>
            {s.name || `DNA sequence ${i + 1}`}
          </option>
        ))}
      </select>
      <p className="hint">
        {options.length
          ? 'From the Plasmids/DNA used in this protocol section at the top.'
          : 'Nothing in the protocol yet: search the repository below and it is added to the section at the top.'}
      </p>
      {onAddModule &&
        (searching ? (
          <PlasmidSearch
            exclude={options.map((o) => o.plasmidId).filter((x): x is string => !!x)}
            onPick={(p) => {
              const entry = entryForPlasmid(p.id, p.name, p.circular)
              onAddModule(entry)
              onChange(entry.id)
              setSearching(false)
            }}
          />
        ) : (
          <button type="button" className="linkbtn" onClick={() => setSearching(true)}>
            Search the whole repository…
          </button>
        ))}
    </div>
  )
}

function Warnings({ list }: { list: string[] }) {
  if (!list.length) return null
  return (
    <ul className="warn-list">
      {list.map((w) => (
        <li key={w}>{w}</li>
      ))}
    </ul>
  )
}

function Mix({ rows, total }: { rows: { component: string; volumeUl: number; note?: string }[]; total: number }) {
  return (
    <div className="table-wrap">
      <table className="tbl">
        <thead>
          <tr>
            <th>Component</th>
            <th className="num">Volume</th>
            <th>Note</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.component}>
              <td>{r.component}</td>
              <td className="num">{ul(r.volumeUl)}</td>
              <td className="muted">{r.note ?? ''}</td>
            </tr>
          ))}
          <tr className="total">
            <td>Total</td>
            <td className="num">{ul(total)}</td>
            <td />
          </tr>
        </tbody>
      </table>
    </div>
  )
}

// ------------------------------------------------------------------ PCR

function usePcr(m: PcrModule, modules: Module[] | undefined) {
  const rules = useCalcRules()
  const template = useTemplateFor(modules, m.templateModule)
  const forward = usePrimerSequence(m.forwardPrimerId, m.forward)
  const reverse = usePrimerSequence(m.reversePrimerId, m.reverse)
  const pol = polymerase(m.polymeraseId)
  const plan = useMemo(
    () =>
      pcrPlan({
        template: template?.sequence ?? '',
        circular: template?.circular ?? true,
        forward: forward.sequence,
        reverse: reverse.sequence,
        polymeraseId: m.polymeraseId,
        secPerKb: pol.secPerKb,
        minExtendS: pol.minExtendS,
        conditions: rules.tm,
      }),
    [template, forward.sequence, reverse.sequence, m.polymeraseId, pol.secPerKb, pol.minExtendS, rules.tm],
  )
  const controls = PCR_CONTROLS.filter((c) => m.controls.includes(c.id))
  const saved: Omit<DnaSaved, 'savedAt'> = {
    summary: plan.productBp ? `${bpLabel(plan.productBp)} product on ${template?.name ?? 'the template'}` : 'PCR — no single product yet',
    rows: [
      { label: 'Template', value: template?.name ?? '—' },
      { label: 'Product', value: plan.productBp ? `${bpLabel(plan.productBp)} (${plan.from}–${plan.to})` : '—' },
      { label: 'Forward primer', value: `${forward.name} · ${tmText(plan.tmForward)}` },
      { label: 'Reverse primer', value: `${reverse.name} · ${tmText(plan.tmReverse)}` },
      { label: 'Annealing', value: tmText(plan.annealC) },
      { label: 'Extension', value: formatDuration(plan.extendS) },
      { label: 'Polymerase', value: pol.name },
      { label: 'Reactions', value: `${m.reactions + controls.length} (${m.reactions} sample, ${controls.length} control)` },
    ],
    table: {
      title: 'Cycling',
      columns: ['Stage', 'Temperature', 'Time'],
      rows: [
        ['Initial denaturation', `${pol.initialC} °C`, formatDuration(pol.initialS)],
        [`Denature (×${pol.cycles})`, `${pol.denatureC} °C`, formatDuration(pol.denatureS)],
        [`Anneal (×${pol.cycles})`, tmText(plan.annealC), formatDuration(pol.annealS)],
        [`Extend (×${pol.cycles})`, `${pol.extendC} °C`, formatDuration(plan.extendS)],
        ['Final extension', `${pol.extendC} °C`, formatDuration(pol.finalS)],
      ],
    },
    controls: controls.map((c) => c.label),
    warnings: plan.warnings,
  }
  return { plan, template, forward, reverse, pol, controls, saved }
}

export function PcrEditor({ m, onChange, modules, onAddModule }: { m: PcrModule; onChange: (m: PcrModule) => void; modules?: Module[]; onAddModule?: (mod: Module) => void }) {
  const primers = usePrimers()
  const polymerases = usePolymerases()
  const openTab = useOpenTab()
  const { plan, template, forward, reverse, controls, saved } = usePcr(m, modules)
  const set = (patch: Partial<PcrModule>) => onChange({ ...m, ...patch })
  useSaved(m, saved, (s) => onChange({ ...m, saved: s }))

  const primerField = (side: 'forward' | 'reverse') => {
    const idKey = side === 'forward' ? 'forwardPrimerId' : 'reversePrimerId'
    const chosen = m[idKey]
    return (
      <div className="field">
        <label htmlFor={`${m.id}-${side}`}>{side === 'forward' ? 'Forward primer' : 'Reverse primer'}</label>
        <select
          id={`${m.id}-${side}`}
          className="input sm"
          value={chosen ?? (m[side] ? 'typed' : '')}
          onChange={(e) => set(e.target.value === 'typed' ? ({ [idKey]: undefined } as Partial<PcrModule>) : ({ [idKey]: e.target.value || undefined, [side]: undefined } as Partial<PcrModule>))}
        >
          <option value="">Nothing chosen</option>
          {primers.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
          <option value="typed">Typed in…</option>
        </select>
        {!chosen && (
          <input
            className="input sm mono"
            aria-label={`${side} primer sequence`}
            value={m[side] ?? ''}
            onChange={(e) => set({ [side]: e.target.value || undefined } as Partial<PcrModule>)}
            placeholder="ACGT…"
          />
        )}
      </div>
    )
  }

  return (
    <div className="stack-s">
      <TemplatePicker id={`${m.id}-template`} modules={modules} value={m.templateModule} onChange={(id) => set({ templateModule: id })} onAddModule={onAddModule} />
      <div className="grid-two">
        {primerField('forward')}
        {primerField('reverse')}
      </div>
      <div className="actions tight">
        <button className="btn sm" type="button" onClick={() => openTab('/primers/design', 'Primer designer')}>
          Design a pair…
        </button>
      </div>
      <div className="grid-two">
        <div className="field">
          <label htmlFor={`${m.id}-pol`}>Polymerase</label>
          <select id={`${m.id}-pol`} className="input sm" value={m.polymeraseId} onChange={(e) => set({ polymeraseId: e.target.value })}>
            {polymerases.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor={`${m.id}-reactions`}>Reactions</label>
          <input
            id={`${m.id}-reactions`}
            className="input sm num"
            type="number"
            min={1}
            value={m.reactions}
            onChange={(e) => set({ reactions: Math.max(1, Math.round(num(e.target.value, 1))) })}
          />
        </div>
      </div>
      <fieldset className="field">
        <legend>Controls</legend>
        {PCR_CONTROLS.map((c) => (
          <label key={c.id} className="check" title={c.why}>
            <input
              type="checkbox"
              checked={m.controls.includes(c.id)}
              onChange={(e) => set({ controls: e.target.checked ? [...m.controls, c.id] : m.controls.filter((x) => x !== c.id) })}
            />
            {c.label}
            <span className="hint">{c.why}</span>
          </label>
        ))}
      </fieldset>
      <label className="check">
        <input type="checkbox" checked={m.keepProduct} onChange={(e) => set({ keepProduct: e.target.checked })} />
        Carry the product on as a numbered fragment
      </label>
      <div className="field">
        <label htmlFor={`${m.id}-note`}>Note (optional)</label>
        <input id={`${m.id}-note`} className="input sm" value={m.note ?? ''} onChange={(e) => set({ note: e.target.value || undefined })} />
      </div>
      {template?.problem && <p className="hint">{template.problem}</p>}
      <PcrResult plan={plan} template={template?.name} forward={forward.name} reverse={reverse.name} controls={controls.map((c) => c.label)} saved={saved} />
    </div>
  )
}

function PcrResult({
  plan,
  saved,
  ctx = 'edit',
}: {
  plan: ReturnType<typeof pcrPlan>
  template?: string
  forward: string
  reverse: string
  controls: string[]
  saved: Omit<DnaSaved, 'savedAt'>
  ctx?: ViewCtx
}) {
  // At the bench the cycling block is the instruction; the Tm and the product
  // length are the reasoning behind it, so they move below it.
  const rows = (
    <dl className="kv">
      {saved.rows.map((r) => (
        <div key={r.label}>
          <dt>{r.label}</dt>
          <dd className="num">{r.value}</dd>
        </div>
      ))}
    </dl>
  )
  return (
    <div className="dna-result">
      <p className="strong">{saved.summary}</p>
      {ctx !== 'run' && rows}
      {saved.table && (
        <div className="table-wrap">
          <table className="tbl">
            <thead>
              <tr>
                {saved.table.columns.map((c) => (
                  <th key={c}>{c}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {saved.table.rows.map((r) => (
                <tr key={r[0]}>
                  {r.map((cell, i) => (
                    <td key={i} className={i ? 'num' : undefined}>
                      {cell}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {ctx === 'run' && rows}
      {!!saved.controls?.length && (
        <p className="muted">
          Also set up: {saved.controls.join(', ')}.
        </p>
      )}
      <Warnings list={plan.warnings} />
    </div>
  )
}

export function PcrView({ m, modules, ctx = 'plan' }: { m: PcrModule; modules?: Module[]; ctx?: ViewCtx }) {
  const { plan, template, forward, reverse, controls, saved } = usePcr(m, modules)
  if (!modules && m.saved) return <SavedView saved={m.saved} note={m.note} ctx={ctx} />
  return (
    <>
      <PcrResult plan={plan} template={template?.name} forward={forward.name} reverse={reverse.name} controls={controls.map((c) => c.label)} saved={saved} ctx={ctx} />
      {m.note && <p className="muted">{m.note}</p>}
    </>
  )
}

/** A table kept on a module, drawn the way the editor drew it. */
function SavedTable({ table }: { table: NonNullable<DnaSaved['table']> }) {
  return (
    <div className="table-wrap">
      {table.title && <p className="eyebrow">{table.title}</p>}
      <table className="tbl">
        <thead>
          <tr>
            {table.columns.map((c) => (
              <th key={c} className={c === 'Component' || c === 'Stage' || c === 'Piece' ? undefined : 'num'}>
                {c}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {table.rows.map((r, i) => (
            <tr key={`${r[0]}-${i}`}>
              {r.map((cell, j) => (
                <td key={j} className={j ? 'num' : undefined}>
                  {cell}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

/**
 * What a step shows where the sequences are out of reach: the answer saved on
 * the module. Its table goes with it — the reaction's volumes are the one
 * thing you need at the bench, and leaving them out was why a digest read
 * well in the builder and badly inside an experiment (V2.25.0).
 */
function SavedView({ saved, note, ctx = 'plan' }: { saved: DnaSaved; note?: string; ctx?: ViewCtx }) {
  const table = saved.table ? <SavedTable table={saved.table} /> : null
  const rows = (
    <dl className="kv">
      {saved.rows.map((r) => (
        <div key={r.label}>
          <dt>{r.label}</dt>
          <dd className="num">{r.value}</dd>
        </div>
      ))}
    </dl>
  )
  return (
    <div className="dna-result">
      <p className="strong">{saved.summary}</p>
      {ctx === 'run' ? (
        <>
          {table}
          {rows}
        </>
      ) : (
        <>
          {rows}
          {table}
        </>
      )}
      {!!saved.controls?.length && <p className="muted">Also set up: {saved.controls.join(', ')}.</p>}
      {!!saved.warnings?.length && <Warnings list={saved.warnings} />}
      {note && <p className="muted">{note}</p>}
    </div>
  )
}

// ------------------------------------------------------------------ digest

function useDigest(m: DigestModule, modules: Module[] | undefined) {
  const rules = useCalcRules()
  const enzymes = useEnzymes()
  const template = useTemplateFor(modules, m.templateModule)
  const plan = useMemo(
    () =>
      digestPlan({
        ...rules.digest,
        dnaUg: m.dnaUg,
        dnaNgPerUl: m.dnaNgPerUl,
        reactionUl: m.reactionUl,
        sequence: template?.sequence ?? '',
        circular: template?.circular ?? true,
        enzymes: m.enzymes,
        enzymes_: enzymes,
      }),
    [rules.digest, m.dnaUg, m.dnaNgPerUl, m.reactionUl, m.enzymes, template, enzymes],
  )
  const kept = plan.fragments.filter((f) => m.keep.includes(fragmentKey(f)))
  const controls = m.includeControls ? digestControls(m.enzymes) : []
  const saved: Omit<DnaSaved, 'savedAt'> = {
    summary: plan.fragments.length
      ? `${m.enzymes.join(' + ') || 'No enzyme'} on ${template?.name ?? 'the sequence'} · ${plan.sizes.map((s) => bpLabel(s)).join(' + ')}`
      : 'Restriction digest — nothing worked out yet',
    rows: [
      { label: 'Sequence', value: template?.name ?? '—' },
      { label: 'Enzymes', value: m.enzymes.join(' + ') || '—' },
      { label: 'Cut sites', value: String(plan.cuts.length) },
      { label: 'Fragments', value: plan.sizes.map((s) => bpLabel(s)).join(' + ') || '—' },
      { label: 'Kept', value: kept.length ? kept.map((f) => bpLabel(f.bp)).join(' + ') : 'none' },
      { label: 'DNA', value: `${m.dnaUg} µg at ${m.dnaNgPerUl} ng/µL` },
    ],
    table: { title: 'Reaction', columns: ['Component', 'Volume', 'Note'], rows: plan.mix.map((r) => [r.component, ul(r.volumeUl), r.note ?? '']) },
    controls: controls.map((c) => c.label),
    warnings: plan.warnings,
  }
  return { plan, template, kept, controls, saved }
}

export function DigestEditor({ m, onChange, modules, onAddModule }: { m: DigestModule; onChange: (m: DigestModule) => void; modules?: Module[]; onAddModule?: (mod: Module) => void }) {
  const enzymes = useEnzymes()
  const { plan, template, controls, saved } = useDigest(m, modules)
  const set = (patch: Partial<DigestModule>) => onChange({ ...m, ...patch })
  useSaved(m, saved, (s) => onChange({ ...m, saved: s }))

  const toggleKeep = (f: Fragment) => {
    const key = fragmentKey(f)
    set({ keep: m.keep.includes(key) ? m.keep.filter((k) => k !== key) : [...m.keep, key] })
  }

  return (
    <div className="stack-s">
      <TemplatePicker id={`${m.id}-template`} modules={modules} value={m.templateModule} onChange={(id) => set({ templateModule: id, keep: [] })} onAddModule={onAddModule} />
      <div className="field">
        <label htmlFor={`${m.id}-enzymes`}>Enzymes</label>
        <div className="chips">
          {m.enzymes.map((e) => (
            <span key={e} className="chip">
              {e}
              <button className="chip-x" type="button" aria-label={`Remove ${e}`} onClick={() => set({ enzymes: m.enzymes.filter((x) => x !== e), keep: [] })}>
                ×
              </button>
            </span>
          ))}
        </div>
        <EnzymePicker id={`${m.id}-enzymes`} enzymes={enzymes} chosen={m.enzymes} onPick={(name) => set({ enzymes: [...m.enzymes, name], keep: [] })} />
      </div>
      <div className="grid-three">
        <div className="field">
          <label htmlFor={`${m.id}-ug`}>DNA <span className="keepcase">(µg)</span></label>
          <input id={`${m.id}-ug`} className="input sm num" type="number" min={0} step={0.1} value={m.dnaUg} onChange={(e) => set({ dnaUg: num(e.target.value, 1) })} />
        </div>
        <div className="field">
          <label htmlFor={`${m.id}-conc`}>Concentration <span className="keepcase">(ng/µL)</span></label>
          <input id={`${m.id}-conc`} className="input sm num" type="number" min={0} step={10} value={m.dnaNgPerUl} onChange={(e) => set({ dnaNgPerUl: num(e.target.value, 200) })} />
        </div>
        <div className="field">
          <label htmlFor={`${m.id}-vol`}>Reaction <span className="keepcase">(µL)</span></label>
          <input id={`${m.id}-vol`} className="input sm num" type="number" min={1} step={5} value={m.reactionUl} onChange={(e) => set({ reactionUl: num(e.target.value, 50) })} />
        </div>
      </div>
      <label className="check">
        <input type="checkbox" checked={m.includeControls} onChange={(e) => set({ includeControls: e.target.checked })} />
        Include controls: each enzyme alone, and an uncut sample
      </label>
      {!!plan.fragments.length && (
        <div className="field">
          <label>Fragments · tick the ones to carry on with</label>
          <ul className="frag-list">
            {plan.fragments.map((f) => (
              <li key={fragmentKey(f)}>
                <label className="check">
                  <input type="checkbox" checked={m.keep.includes(fragmentKey(f))} onChange={() => toggleKeep(f)} />
                  <span className="num strong">{bpLabel(f.bp)}</span>
                  <span className="muted">{fragmentLabel(f).replace(`${bpLabel(f.bp)} `, '')}</span>
                </label>
              </li>
            ))}
          </ul>
        </div>
      )}
      <div className="field">
        <label htmlFor={`${m.id}-note`}>Note (optional)</label>
        <input id={`${m.id}-note`} className="input sm" value={m.note ?? ''} onChange={(e) => set({ note: e.target.value || undefined })} />
      </div>
      {template?.problem && <p className="hint">{template.problem}</p>}
      <DigestResult plan={plan} saved={saved} controls={controls} />
    </div>
  )
}

function DigestResult({
  plan,
  saved,
  controls,
  ctx = 'edit',
}: {
  plan: ReturnType<typeof digestPlan>
  saved: Omit<DnaSaved, 'savedAt'>
  controls: { label: string; why: string }[]
  ctx?: ViewCtx
}) {
  // What to pipette comes first at the bench; the fragments you expect to see
  // come first everywhere else, because there they are the point of the step.
  const bar = plan.fragments.length ? <FragmentBar fragments={plan.fragments} /> : null
  return (
    <div className="dna-result">
      <p className="strong">{saved.summary}</p>
      {ctx !== 'run' && bar}
      <Mix rows={plan.mix} total={plan.totalUl} />
      {ctx === 'run' && bar}
      {!!controls.length && (
        <ul className="control-list">
          {controls.map((c) => (
            <li key={c.label}>
              <span className="strong">{c.label}</span> <span className="muted">{c.why}</span>
            </li>
          ))}
        </ul>
      )}
      <Warnings list={plan.warnings} />
    </div>
  )
}

/** The fragments as a bar, longest first: the picture a gel would give. */
function FragmentBar({ fragments }: { fragments: Fragment[] }) {
  const sorted = [...fragments].sort((a, b) => b.bp - a.bp)
  const longest = sorted[0]?.bp || 1
  return (
    <ul className="frag-bars" aria-label="Fragments">
      {sorted.map((f) => (
        <li key={fragmentKey(f)}>
          <span className="frag-bar" style={{ width: `${Math.max(6, (f.bp / longest) * 100)}%` }} />
          <span className="num">{bpLabel(f.bp)}</span>
          <span className="muted">{f.cutAt ?? 'end'} → {f.cutTo ?? 'end'}</span>
        </li>
      ))}
    </ul>
  )
}

export function DigestView({ m, modules, ctx = 'plan' }: { m: DigestModule; modules?: Module[]; ctx?: ViewCtx }) {
  const { plan, controls, saved } = useDigest(m, modules)
  if (!modules && m.saved) return <SavedView saved={m.saved} note={m.note} ctx={ctx} />
  return (
    <>
      <DigestResult plan={plan} saved={saved} controls={controls} ctx={ctx} />
      {m.note && <p className="muted">{m.note}</p>}
    </>
  )
}

// ------------------------------------------------------------------ Gibson

function useGibson(m: GibsonModule, modules: Module[] | undefined) {
  const rules = useCalcRules()
  const products = useDnaProducts(modules)
  const available = productsBefore(products, modules, m.id)
  const pieces: GibsonPiece[] = useMemo(() => {
    const byKey = new Map(available.map((p) => [p.key, p]))
    const piece = (key: string, role: 'vector' | 'insert'): GibsonPiece | null => {
      const p = byKey.get(key)
      return p ? { key, label: `${p.label} (${bpLabel(p.bp)})`, bp: p.bp, ngPerUl: m.concentrations[key] ?? 0, role } : null
    }
    return [
      ...(m.vector ? [piece(m.vector, 'vector')] : []),
      ...m.inserts.map((k) => piece(k, 'insert')),
    ].filter((p): p is GibsonPiece => !!p)
  }, [available, m.vector, m.inserts, m.concentrations])

  const plan = useMemo(
    () =>
      gibsonPlan({
        pieces,
        reactionUl: m.reactionUl,
        vectorPmol: m.vectorPmol,
        insertRatio: m.insertRatio,
        masterMixX: rules.gibson.masterMixX,
      }),
    [pieces, m.reactionUl, m.vectorPmol, m.insertRatio, rules.gibson.masterMixX],
  )
  const saved: Omit<DnaSaved, 'savedAt'> = {
    summary: pieces.length
      ? `${pieces.length} pieces · ${plan.totalPmol.toFixed(2)} pmol in ${m.reactionUl} µL · ${plan.incubationMinutes} min at 50 °C`
      : 'Gibson assembly — nothing picked yet',
    rows: [
      { label: 'Pieces', value: String(pieces.length) },
      { label: 'Total DNA', value: `${plan.totalPmol.toFixed(2)} pmol (recommended ${plan.recommended[0]}–${plan.recommended[1]})` },
      { label: 'Master mix', value: ul(plan.masterMixUl) },
      { label: 'Water', value: ul(Math.max(0, plan.waterUl)) },
      { label: 'Incubation', value: `${plan.incubationMinutes} min at 50 °C` },
    ],
    table: {
      title: 'Each piece',
      columns: ['Piece', 'Length', 'pmol', 'ng', 'Volume'],
      rows: plan.rows.map((r) => [r.label, bpLabel(r.bp), r.pmol.toFixed(3), r.ng.toFixed(1), ul(r.ul)]),
    },
    controls: m.includeControls ? plan.controls.map((c) => c.label) : [],
    warnings: plan.warnings,
  }
  return { plan, pieces, available, saved }
}

export function GibsonEditor({ m, onChange, modules }: { m: GibsonModule; onChange: (m: GibsonModule) => void; modules?: Module[] }) {
  const { plan, available, saved } = useGibson(m, modules)
  const set = (patch: Partial<GibsonModule>) => onChange({ ...m, ...patch })
  useSaved(m, saved, (s) => onChange({ ...m, saved: s }))
  const rules = useCalcRules()

  return (
    <div className="stack-s">
      {!available.length && <p className="hint">Nothing to assemble yet: a digest or a PCR earlier in the protocol has to keep a fragment first.</p>}
      <div className="field">
        <label htmlFor={`${m.id}-vector`}>Backbone</label>
        <select id={`${m.id}-vector`} className="input sm" value={m.vector ?? ''} onChange={(e) => set({ vector: e.target.value || undefined })}>
          <option value="">Nothing chosen</option>
          {available.map((p) => (
            <option key={p.key} value={p.key}>
              {p.label} · {bpLabel(p.bp)}
            </option>
          ))}
        </select>
      </div>
      <div className="field">
        <label>Inserts</label>
        <ul className="pick-list">
          {available
            .filter((p) => p.key !== m.vector)
            .map((p) => (
              <li key={p.key}>
                <label className="check">
                  <input
                    type="checkbox"
                    checked={m.inserts.includes(p.key)}
                    onChange={(e) => set({ inserts: e.target.checked ? [...m.inserts, p.key] : m.inserts.filter((k) => k !== p.key) })}
                  />
                  {p.label} <span className="muted num">{bpLabel(p.bp)}</span>
                  <span className="hint">{p.from}</span>
                </label>
              </li>
            ))}
        </ul>
      </div>
      {!!(m.vector ? [m.vector, ...m.inserts] : m.inserts).length && (
        <div className="field">
          <label>Concentrations <span className="keepcase">(ng/µL)</span></label>
          <div className="grid-two">
            {(m.vector ? [m.vector, ...m.inserts] : m.inserts).map((key) => {
              const p = available.find((x) => x.key === key)
              return (
                <label key={key} className="field inline">
                  <span>{p?.label ?? key}</span>
                  <input
                    className="input sm num"
                    type="number"
                    min={0}
                    step={5}
                    value={m.concentrations[key] ?? ''}
                    onChange={(e) => set({ concentrations: { ...m.concentrations, [key]: num(e.target.value, 0) } })}
                  />
                </label>
              )
            })}
          </div>
          <p className="hint">Measured on the Nanodrop or the Qubit after the clean-up.</p>
        </div>
      )}
      <div className="grid-three">
        <div className="field">
          <label htmlFor={`${m.id}-vol`}>Reaction <span className="keepcase">(µL)</span></label>
          <input id={`${m.id}-vol`} className="input sm num" type="number" min={5} step={5} value={m.reactionUl} onChange={(e) => set({ reactionUl: num(e.target.value, 20) })} />
        </div>
        <div className="field">
          <label htmlFor={`${m.id}-pmol`}>Vector (pmol)</label>
          <input
            id={`${m.id}-pmol`}
            className="input sm num"
            type="number"
            min={0}
            step={0.01}
            value={m.vectorPmol}
            onChange={(e) => set({ vectorPmol: num(e.target.value, rules.gibson.vectorPmol) })}
          />
        </div>
        <div className="field">
          <label htmlFor={`${m.id}-ratio`}>Insert : vector</label>
          <input
            id={`${m.id}-ratio`}
            className="input sm num"
            type="number"
            min={0.5}
            step={0.5}
            value={m.insertRatio}
            onChange={(e) => set({ insertRatio: num(e.target.value, rules.gibson.insertRatio) })}
          />
        </div>
      </div>
      <label className="check">
        <input type="checkbox" checked={m.includeControls} onChange={(e) => set({ includeControls: e.target.checked })} />
        Include the vector-only control
      </label>
      <div className="field">
        <label htmlFor={`${m.id}-note`}>Note (optional)</label>
        <input id={`${m.id}-note`} className="input sm" value={m.note ?? ''} onChange={(e) => set({ note: e.target.value || undefined })} />
      </div>
      <GibsonResult plan={plan} saved={saved} showControls={m.includeControls} />
    </div>
  )
}

function GibsonResult({ plan, saved, showControls }: { plan: ReturnType<typeof gibsonPlan>; saved: Omit<DnaSaved, 'savedAt'>; showControls: boolean }) {
  return (
    <div className="dna-result">
      <p className="strong">{saved.summary}</p>
      {!!plan.rows.length && (
        <div className="table-wrap">
          <table className="tbl">
            <thead>
              <tr>
                <th>Piece</th>
                <th className="num">Length</th>
                <th className="num">pmol</th>
                <th className="num">ng</th>
                <th className="num">Volume</th>
              </tr>
            </thead>
            <tbody>
              {plan.rows.map((r) => (
                <tr key={r.key}>
                  <td>
                    {r.label} {r.role === 'vector' && <span className="tag">backbone</span>}
                  </td>
                  <td className="num">{bpLabel(r.bp)}</td>
                  <td className="num">{r.pmol.toFixed(3)}</td>
                  <td className="num">{r.ng.toFixed(1)}</td>
                  <td className="num">{ul(r.ul)}</td>
                </tr>
              ))}
              <tr>
                <td>Gibson master mix (2×)</td>
                <td colSpan={3} />
                <td className="num">{ul(plan.masterMixUl)}</td>
              </tr>
              <tr>
                <td>Water</td>
                <td colSpan={3} />
                <td className="num">{ul(Math.max(0, plan.waterUl))}</td>
              </tr>
              <tr className="total">
                <td>Total</td>
                <td colSpan={3} />
                <td className="num">{ul(plan.reactionUl)}</td>
              </tr>
            </tbody>
          </table>
        </div>
      )}
      <p className="muted">
        {plan.incubationMinutes} min at 50 °C, then transform 2 µL. Total DNA {plan.totalPmol.toFixed(2)} pmol against the recommended{' '}
        {plan.recommended[0]}–{plan.recommended[1]} pmol for this many pieces.
      </p>
      {showControls && !!plan.controls.length && (
        <ul className="control-list">
          {plan.controls.map((c) => (
            <li key={c.label}>
              <span className="strong">{c.label}</span> <span className="muted">{c.why}</span>
            </li>
          ))}
        </ul>
      )}
      <Warnings list={plan.warnings} />
    </div>
  )
}

export function GibsonView({ m, modules, ctx = 'plan' }: { m: GibsonModule; modules?: Module[]; ctx?: ViewCtx }) {
  const { plan, saved } = useGibson(m, modules)
  if (!modules && m.saved) return <SavedView saved={m.saved} note={m.note} ctx={ctx} />
  return (
    <>
      <GibsonResult plan={plan} saved={saved} showControls={m.includeControls} />
      {m.note && <p className="muted">{m.note}</p>}
    </>
  )
}

/** Picomoles of a piece, for the hint beside a concentration box. */
export const pmolHint = (ng: number, bp: number) => `${pmolOf(ng, bp).toFixed(3)} pmol`

export type { DnaProduct, PcrControl }
