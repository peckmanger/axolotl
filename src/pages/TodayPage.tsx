import { Link } from 'react-router-dom'
import { Chip, useExperiments, useProjects } from '../projects/ProjectsPages'
import { useRecords, useStorage } from '../storage/StorageProvider'
import { Empty } from './Page'

const isoDay = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

const sameDay = (a: Date, b: Date) => a.toDateString() === b.toDateString()

export function TodayPage() {
  const now = new Date()
  const { storage } = useStorage()
  const events = useRecords('calendar_events')
    .map((r) => r.data as { id: string; title: string; starts_at: string })
    .filter((e) => sameDay(new Date(e.starts_at), now))
    .sort((a, b) => a.starts_at.localeCompare(b.starts_at))
  const tasks = useRecords('tasks')
    .map((r) => r.data as { id: string; title: string; due?: string; done?: boolean })
    .filter((t) => !t.done)
  const runs = useRecords('runs').filter((r) => r.data.status === 'running')
  const projects = useProjects().live
  const planned = useExperiments().live.filter((x) => x.planned_date === isoDay(now) && x.status !== 'cancelled')

  return (
    <div className="page">
      <div className="today-date">
        <div className="big num" aria-label={now.toDateString()}>
          {now.getDate()}
        </div>
        <div className="meta">
          {now.toLocaleDateString('en-GB', { month: 'short' })}
          <br />
          {now.toLocaleDateString('en-GB', { weekday: 'short' })}
          <em>{runs.length ? `${runs.length} running` : `${events.length + planned.length} planned`}</em>
        </div>
      </div>

      <div className="today-grid">
        <section className="section rule-top" aria-label="Today's schedule">
          {planned.map((x) => {
            const p = projects.find((p) => p.id === x.project_id)
            return (
              <Link className="row link" key={x.id} to={`/experiments/${x.id}`}>
                <Chip colour={p?.colour ?? '#0b0b0b'} label={x.code} />
                <span className="grow strong">{x.name}</span>
                <span className="tag idle">{x.status}</span>
              </Link>
            )
          })}
          {events.length === 0 && planned.length === 0 ? (
            <div style={{ paddingTop: 14 }}>
              <Empty title="Nothing scheduled">
                {storage.role === 'master'
                  ? 'Experiments you plan for today show up here. Calendar entries follow in a later update.'
                  : 'Entries you plan on the Mac show up here, and stay available offline.'}
              </Empty>
            </div>
          ) : (
            events.map((e) => (
              <div className="row" key={e.id}>
                <b>{new Date(e.starts_at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}</b>
                <span className="grow">{e.title}</span>
              </div>
            ))
          )}
        </section>
        <section className="section">
          <h2 className="h2">To-do</h2>
          {tasks.length === 0 ? (
            <div className="row muted">Nothing due.</div>
          ) : (
            tasks.map((t) => (
              <div className="row" key={t.id}>
                <span className="grow">{t.title}</span>
                {t.due && <span className="end num">{t.due}</span>}
              </div>
            ))
          )}
        </section>
      </div>
    </div>
  )
}
