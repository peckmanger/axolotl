import { Link } from 'react-router-dom'
import { isOpen, snapshotOf, stepsOf } from '../domain/runs'
import { useRuns } from '../runs/useRuns'
import { Empty, PageHead } from './Page'

export function LabBookPage() {
  const runs = useRuns()
  const fmt = (iso: string) => new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })
  return (
    <>
      <PageHead crumb="Lab book" title="Runs" />
      <div className="page">
        {runs.length === 0 ? (
          <Empty title="No runs yet">Start a run from an experiment or a locked protocol. Each run keeps a frozen copy of the protocol and everything you log, and is written into your folder under lab-book/runs.</Empty>
        ) : (
          <section className="section rule-top">
            {runs.map(({ run, state }) => {
              const v = snapshotOf(run)
              const steps = stepsOf(v).length
              const dev = state.notes.filter((n) => n.kind === 'deviation').length
              return (
                <Link className="row link" key={run.id} to={`/runs/${run.id}`}>
                  <span className="grow">
                    <span className="strong">{v.name}</span> <span className="muted">v{v.version_no}</span>
                    <span className="muted small" style={{ display: 'block' }}>
                      {fmt(run.started_at)}
                      {run.device ? ` · ${run.device}` : ''}
                    </span>
                  </span>
                  {dev > 0 && <span className="tag warn">{dev} deviation{dev === 1 ? '' : 's'}</span>}
                  <span className="num muted nowrap">
                    {state.done.size}/{steps}
                  </span>
                  <span className={`tag ${isOpen(run) ? 'live' : run.status === 'finished' ? 'ok' : 'warn'}`}>{run.status}</span>
                </Link>
              )
            })}
          </section>
        )}
      </div>
    </>
  )
}

export function PlanPage() {
  return (
    <>
      <PageHead crumb="Plan" title="Calendar & to-dos" />
      <div className="page">
        <Empty title="Coming in phase 2">Day and week views with project colours, recurring events and reminders.</Empty>
      </div>
    </>
  )
}

const CALCS = ['Molarity', 'Dilution', '% solution', 'Agarose gel', 'RCF ↔ RPM', 'SDS-PAGE', 'PCR mix', 'Gibson']

export function CalcPage() {
  return (
    <>
      <PageHead crumb="Calculators" title="Calculators" />
      <div className="page">
        <div className="calc-grid">
          {CALCS.map((c) => (
            <span key={c}>
              {c}
              <span className="tag idle">Soon</span>
            </span>
          ))}
        </div>
      </div>
    </>
  )
}
