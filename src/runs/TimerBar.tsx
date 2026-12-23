import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { clock, isOpen, remaining, snapshotOf, stepOfModule, stepsOf } from '../domain/runs'
import { alertOnce, notify, ring } from './alarm'
import { useShareState } from '../sharing/useShares'
import { useRuns } from './useRuns'
import { useRecords } from '../storage/StorageProvider'
import { useTimerJobs } from '../notify/timerJobs'

/**
 * Live status bar, on every screen: every running timer of your open runs, and
 * the ones you started in a run somebody shares with you.
 */
export function TimerBar() {
  const runs = useRuns(true)
  const me = useShareState()?.me
  const mine = new Set(useRecords('runs').map((r) => r.id))
  const [now, setNow] = useState(Date.now())
  const timers = runs
    .filter((r) => isOpen(r.run))
    .flatMap((r) => r.state.timers.filter((t) => !t.stoppedAt && (mine.has(r.run.id) || (!!me && t.by === me))).map((t) => ({ t, r })))
    .sort((a, b) => a.t.endsAt.localeCompare(b.t.endsAt))

  // The same timers, scheduled on the server, so they ring with Axolotl closed:
  // on the devices of whoever started them, when several people share a run.
  useTimerJobs(
    timers.filter(({ t, r }) => (t.by ? t.by === me : mine.has(r.run.id))).map(({ t, r }) => {
      const step = stepOfModule(stepsOf(snapshotOf(r.run)), t.stepId)
      return { id: t.id, endsAt: t.endsAt, title: `${t.label} is done`, body: snapshotOf(r.run).name, url: `/runs/${r.run.id}${step ? `?step=${step.index + 1}` : ''}` }
    }),
  )

  useEffect(() => {
    if (!timers.length) return
    const i = setInterval(() => setNow(Date.now()), 250)
    return () => clearInterval(i)
  }, [timers.length])

  useEffect(() => {
    for (const { t, r } of timers) {
      if (remaining(t, now) <= 0 && alertOnce(t.id)) {
        ring()
        void notify(`${t.label} is done`, snapshotOf(r.run).name, t.id)
      }
    }
  }, [now, timers])

  if (!timers.length) return null
  return (
    <div className="timerbar" role="status" aria-label="Running timers">
      {timers.map(({ t, r }) => {
        const left = remaining(t, now)
        const step = stepOfModule(stepsOf(snapshotOf(r.run)), t.stepId)
        return (
          <Link key={t.id} to={`/runs/${r.run.id}${step ? `?step=${step.index + 1}` : ''}`} className={`tchip${left <= 0 ? ' over' : ''}`}>
            <span className="tlabel ellipsis">{left <= 0 ? `Done · ${t.label}` : t.label}</span>
            <span className="tclock num">{clock(left)}</span>
          </Link>
        )
      })}
    </div>
  )
}
