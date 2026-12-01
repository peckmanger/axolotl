import { useCallback, useState } from 'react'
import { CALC_KINDS, type CalcKind, type CalcSaved, type CalculatorModule, type Module } from '../domain/modules'
import { experimentRow, removeExperimentCalc, setExperimentCalc, type Experiment, type ExperimentCalc } from '../domain/projects'
import { CalcResultView, OpenCalculator } from '../calc/CalcModule'
import { calcUrl, experimentCalcTarget } from '../calc/link'
import { useAction } from '../lib/useAction'
import { useOpenTab } from '../shell/tabs'
import { useStorage } from '../storage/StorageProvider'
import { BlurInput } from '../projects/ProjectsPages'

// Calculations for this one experiment.
//
// A protocol's numbers are written for the usual case; an experiment often
// needs more tubes, another gel percentage, one more Gibson fragment. Here
// you change a protocol's calculator, or add one the protocol lacks, without
// touching the protocol. The calculator opens in a tab of its own, as it does
// from the builder; "Use these numbers" brings the answer back to this page.
// What is saved here is a deviation: shown beside the protocol's numbers,
// copied into every run started from the experiment, and exported with it.

const kindLabel = (k: string) => CALC_KINDS.find((c) => c.id === k)?.label ?? 'Calculator'

/** The protocol's calculators, in protocol order. */
export const protocolCalcs = (modules: Module[]) => modules.filter((m): m is CalculatorModule => m.type === 'calculator')

/** A stand-in module, so a calculation added here opens the calculator the same way a protocol step does. */
const asModule = (c: ExperimentCalc, base?: CalculatorModule): CalculatorModule => ({
  ...(base ?? { id: c.id, type: 'calculator', calc: c.calc, inputs: {} }),
  title: c.title,
  ...(c.result ? { result: c.result, inputs: c.result.inputs } : {}),
})

export function ExperimentCalcs({ experiment: x, modules, canAuthor }: { experiment: Experiment; modules: Module[]; canAuthor: boolean }) {
  const { storage } = useStorage()
  const { error, run } = useAction()
  const openTab = useOpenTab()
  const [adding, setAdding] = useState<CalcKind | ''>('')
  const fromProtocol = protocolCalcs(modules)
  const mine = x.settings.calcs ?? []
  const extras = mine.filter((c) => !c.moduleId || !fromProtocol.some((m) => m.id === c.moduleId))

  const save = useCallback(
    (c: ExperimentCalc) => run(() => storage.save('experiments', experimentRow({ ...x, settings: setExperimentCalc(x.settings, c) }))),
    [run, storage, x],
  )
  const remove = (id: string) => run(() => storage.save('experiments', experimentRow({ ...x, settings: removeExperimentCalc(x.settings, id) })))

  const add = () => {
    if (!adding) return
    const c: ExperimentCalc = { id: crypto.randomUUID(), moduleId: null, calc: adding, title: kindLabel(adding), result: null }
    setAdding('')
    void save(c)
    // Straight into the calculator; the answer is collected when you come back.
    openTab(calcUrl(c.calc, experimentCalcTarget(x.id, c.id), `${c.title} · ${x.name}`), kindLabel(c.calc))
  }

  if (!canAuthor && !fromProtocol.length && !mine.length) return null

  return (
    <section className="section" aria-labelledby="s-calcs">
      <h2 className="h2" id="s-calcs">
        Calculations
      </h2>
      <p className="hint">
        Change a calculation for this experiment only, or add one the protocol does not have. The protocol stays as it is; the change is kept here as a deviation and goes
        into the lab book of every run you start from this experiment.
      </p>
      {error && <p className="error" role="alert">{error}</p>}
      {fromProtocol.length === 0 && extras.length === 0 && <div className="row muted">The protocol has no calculators.</div>}

      {fromProtocol.map((m) => {
        const own = mine.find((c) => c.moduleId === m.id)
        const changed = !!own?.result
        return (
          <div key={m.id} className={`xcalc${changed ? ' changed' : ''}`}>
            <div className="xcalc-head">
              <strong className="grow">{m.title?.trim() || kindLabel(m.calc)}</strong>
              {changed ? <span className="tag warn">Deviation</span> : <span className="tag idle">As in the protocol</span>}
            </div>
            <div className={changed ? 'xcalc-pair' : ''}>
              {changed && (
                <div>
                  <div className="eyebrow">This experiment</div>
                  <CalcResultView result={own!.result!} calc={m.calc} />
                </div>
              )}
              <div className={changed ? 'xcalc-was' : ''}>
                {changed && <div className="eyebrow">Protocol</div>}
                <CalcResultView result={m.result} calc={m.calc} />
              </div>
            </div>
            {changed && canAuthor && (
              <div className="field">
                <label htmlFor={`why-${m.id}`}>Why it differs (optional)</label>
                <BlurInput id={`why-${m.id}`} value={own!.why ?? ''} placeholder="e.g. 12 samples instead of 8" onCommit={(why) => save({ ...own!, why: why.trim() || undefined })} />
              </div>
            )}
            {changed && !canAuthor && own!.why && <p className="muted">{own!.why}</p>}
            {canAuthor && (
              <div className="actions tight">
                <OpenCalculator
                  m={own?.result ? asModule(own, m) : m}
                  target={experimentCalcTarget(x.id, m.id)}
                  label={changed ? 'Adjust again' : 'Adjust for this experiment'}
                  onResult={(result: CalcSaved) => void save({ id: m.id, moduleId: m.id, calc: result.calc, title: m.title?.trim() || kindLabel(m.calc), result, why: own?.why })}
                />
                {own && (
                  <button className="btn" onClick={() => void remove(own.id)}>
                    Back to the protocol&rsquo;s numbers
                  </button>
                )}
              </div>
            )}
          </div>
        )
      })}

      {extras.map((c) => (
        <div key={c.id} className="xcalc changed">
          <div className="xcalc-head">
            {canAuthor ? (
              <BlurInput className="input sm grow" aria-label="Name of the calculation" value={c.title} onCommit={(t) => t.trim() && save({ ...c, title: t.trim() })} />
            ) : (
              <strong className="grow">{c.title}</strong>
            )}
            <span className="tag warn">Added</span>
          </div>
          <CalcResultView result={c.result ?? undefined} calc={c.calc} />
          {canAuthor && (
            <div className="field">
              <label htmlFor={`why-${c.id}`}>Why it was added (optional)</label>
              <BlurInput id={`why-${c.id}`} value={c.why ?? ''} onCommit={(why) => save({ ...c, why: why.trim() || undefined })} />
            </div>
          )}
          {canAuthor && (
            <div className="actions tight">
              <OpenCalculator
                m={asModule(c)}
                target={experimentCalcTarget(x.id, c.id)}
                label={c.result ? 'Work it out again' : 'Open calculator'}
                onResult={(result: CalcSaved) => void save({ ...c, calc: result.calc, result })}
              />
              <button className="btn" onClick={() => void remove(c.id)}>
                Remove
              </button>
            </div>
          )}
        </div>
      ))}

      {canAuthor && (
        <div className="actions">
          <select className="input sm" aria-label="Calculator to add" value={adding} onChange={(e) => setAdding(e.target.value as CalcKind | '')}>
            <option value="">Add a calculation…</option>
            {CALC_KINDS.map((k) => (
              <option key={k.id} value={k.id}>
                {k.label}
              </option>
            ))}
          </select>
          <button className="btn" disabled={!adding} onClick={add}>
            Add and open
          </button>
        </div>
      )}
    </section>
  )
}

