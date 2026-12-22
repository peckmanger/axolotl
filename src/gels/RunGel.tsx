import { useEffect, useState } from 'react'
import { runEstimate } from '../domain/gelPlan'
import { useCalcRules } from '../domain/calcRules'
import { parseSize } from '../domain/ladders'
import { ladderKindOf, type GelData } from '../domain/gels'
import type { GelModule } from '../domain/modules'
import { GelPicture } from './GelEditor'

// A gel during a run (V2.24.0), in the three things you actually do: pour it
// and let it set, load it against the lane plan, then run it.
//
// Each stage has what that stage needs and nothing else — a timer while the
// gel sets, the lanes as a tick list while you load (a lane you have loaded is
// hard to tell from one you have not), and the run time with the picture of
// what you expect to see. The timers are the run's own timers, so they carry
// on at the top of the screen when you walk away.

export type GelStage = 'pour' | 'load' | 'run'

const STAGES: { id: GelStage; label: string }[] = [
  { id: 'pour', label: 'Pour' },
  { id: 'load', label: 'Load' },
  { id: 'run', label: 'Run' },
]

/** Minutes a gel is left to set. Not a Settings number: it is the same everywhere. */
export const SETTING_MINUTES = 30

export function RunGel({
  m,
  open,
  ticks,
  onTick,
  onTimer,
  running,
}: {
  m: GelModule
  open: boolean
  /** Which lanes are loaded, by index. */
  ticks: boolean[]
  onTick: (index: number, checked: boolean) => void
  /** Starts one of the run's timers. */
  onTimer: (label: string, seconds: number) => void
  /** The timer for this step, when one is going. */
  running?: { label: string; left: number }
}) {
  const rules = useCalcRules()
  const gel = m.gel
  const percent = Number((gel.percent ?? '').replace(/[^\d.]/g, '')) || 1
  const estimate = runEstimate(percent, { ...rules.gel, ...m.rules })
  const loaded = gel.lanes.filter((_, i) => ticks[i]).length
  const [stage, setStage] = useState<GelStage>(loaded ? 'load' : 'pour')
  // Once every lane is loaded, the next thing you do is run it.
  useEffect(() => {
    if (loaded && loaded === gel.lanes.length) setStage('run')
  }, [loaded, gel.lanes.length])

  return (
    <div className="run-gel">
      <div className="seg" role="tablist" aria-label="Gel stage">
        {STAGES.map((s) => (
          <button key={s.id} type="button" role="tab" aria-selected={stage === s.id} className={stage === s.id ? 'on' : ''} onClick={() => setStage(s.id)}>
            {s.label}
          </button>
        ))}
      </div>

      {stage === 'pour' && (
        <div className="stack-s">
          <p>
            <span className="strong">{gel.percent ?? '1 %'} agarose</span>
            <span className="muted"> · {gel.lanes.length} lanes</span>
          </p>
          <p className="hint">Melt, cool to about 55 °C before the stain goes in, pour, and leave it to set for {SETTING_MINUTES} min.</p>
          {open && (
            <button className="btn primary block" onClick={() => onTimer('Gel setting', SETTING_MINUTES * 60)}>
              Start the setting timer
            </button>
          )}
        </div>
      )}

      {stage === 'load' && (
        <ol className="run-lanes" aria-label="Lanes to load">
          {gel.lanes.map((l, i) => (
            <li key={l.id} className={ticks[i] ? 'done' : undefined}>
              <label className="check">
                <input type="checkbox" checked={!!ticks[i]} disabled={!open} onChange={(e) => onTick(i, e.target.checked)} />
                <span className="num">{i + 1}</span>
                <span className="strong">{l.ladder ? 'Ladder' : l.sample || '—'}</span>
                {l.amount && <span className="muted">{l.amount}</span>}
                {l.expected && <span className="muted num">expect {l.expected}</span>}
                {l.note && <span className="hint">{l.note}</span>}
              </label>
            </li>
          ))}
        </ol>
      )}

      {stage === 'run' && (
        <div className="stack-s">
          <p>
            <span className="strong">
              {estimate.volts} V for about {estimate.minutes} min
            </span>
            <span className="muted"> · {estimate.speedCmPerHour.toFixed(1)} cm/h</span>
          </p>
          <p className="hint">{estimate.note} Stop it when the dye front has gone far enough, not when the timer says so.</p>
          {open && (
            <button className="btn primary block" onClick={() => onTimer(`Gel ${gel.percent ?? ''}`.trim(), estimate.minutes * 60)}>
              Start the run timer
            </button>
          )}
          {running && (
            <p className="hint">
              {running.label}: {Math.max(0, Math.round(running.left / 60000))} min left.
            </p>
          )}
          <GelPicture gel={gel} />
          <p className="hint">
            Where the bands should land, read against the ladder. It is worked out from the sizes, not photographed: over the resolving range of a{' '}
            {gel.percent ?? '1 %'} gel, migration is close to linear in the logarithm of size.
          </p>
        </div>
      )}
    </div>
  )
}

/** The sizes a gel expects, for anything that wants to check them. */
export const expectedSizes = (gel: GelData): number[] =>
  gel.lanes.map((l) => parseSize(l.expected, ladderKindOf(gel.kind))).filter((n): n is number => n !== null)
