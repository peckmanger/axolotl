import { useState } from 'react'
import { Link } from 'react-router-dom'
import { today } from '../domain/calendar'
import { daysIn, logOf, projected, statusOf, type CultureLine } from '../domain/cultures'
import { experimentRow, setExperimentCulture, type Experiment } from '../domain/projects'
import { useAction } from '../lib/useAction'
import { useWorkingHours } from '../lib/workingHoursStore'
import { useStorage } from '../storage/StorageProvider'
import { useCultures } from './useCultures'

const pc = (x: number) => `${x >= 10 ? x.toFixed(1) : x.toFixed(2)} %`

/** The cultures an experiment uses, how each is doing, and a way to add one. Lives on the experiment page. */
export function ExperimentCultures({ experiment, canAuthor }: { experiment: Experiment; canAuthor: boolean }) {
  const { storage } = useStorage()
  const { lines, logs } = useCultures(true)
  const { busy, error, run } = useAction()
  const [pick, setPick] = useState('')
  const ids = experiment.settings.cultureIds ?? []
  const linked = ids.map((id) => lines.find((l) => l.id === id)).filter((l): l is CultureLine => !!l)
  const offer = lines.filter((l) => l.status === 'active' && !ids.includes(l.id)).sort((a, b) => a.name.localeCompare(b.name))
  const day = today()
  const workDays = useWorkingHours().days
  const link = (lineId: string, on: boolean) =>
    run(() => storage.save('experiments', experimentRow({ ...experiment, settings: setExperimentCulture(experiment.settings, lineId, on) })))
  if (!linked.length && !canAuthor) return null
  return (
    <section className="section" aria-labelledby="s-cultures">
      <h2 className="h2" id="s-cultures">
        Cultures
      </h2>
      {error && <p className="error" role="alert">{error}</p>}
      {linked.length === 0 && <div className="row muted">No cultures linked.</div>}
      {linked.map((l) => {
        const now = l.status === 'active' ? projected(logOf(l.id, logs), new Date()) : null
        const needs = l.status === 'active' ? statusOf(l, logs, day, workDays).alerts.length : 0
        return (
          <div className="row" key={l.id}>
            <Link to={`/cultures/${l.id}`} className="strong grow">
              {l.name}
              {l.strain ? <span className="muted"> · {l.strain}</span> : null}
            </Link>
            {l.status === 'active' && (
              <span className="num muted">
                Day {daysIn(l, day) ?? '—'}
                {now ? ` · ${pc(now.value)}` : ''}
              </span>
            )}
            {l.status === 'frozen' && l.lab_item_no && <span className="num muted">#{l.lab_item_no}</span>}
            <span className={`tag ${l.status === 'active' ? (needs ? 'warn' : 'live') : l.status === 'frozen' ? 'idle' : 'warn'}`}>
              {l.status === 'active' ? (needs ? 'running · needs care' : 'running') : l.status === 'frozen' ? 'frozen' : 'discarded'}
            </span>
            {canAuthor && (
              <button className="iconbtn sm" aria-label={`Unlink ${l.name}`} disabled={busy} onClick={() => void link(l.id, false)}>
                ×
              </button>
            )}
          </div>
        )
      })}
      {canAuthor && offer.length > 0 && (
        <div className="todo-add">
          <select className="input" aria-label="Culture to link" value={pick} onChange={(e) => setPick(e.target.value)}>
            <option value="">Add a culture in use…</option>
            {offer.map((l) => (
              <option key={l.id} value={l.id}>
                {l.name}
                {l.strain ? ` · ${l.strain}` : ''}
              </option>
            ))}
          </select>
          <button
            className="btn"
            disabled={busy || !pick}
            onClick={() =>
              void link(pick, true).then(() => setPick(''))
            }
          >
            Link
          </button>
        </div>
      )}
    </section>
  )
}
