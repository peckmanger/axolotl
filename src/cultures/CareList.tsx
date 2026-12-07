import { useMemo } from 'react'
import { Link } from 'react-router-dom'
import { addDays, today as localToday } from '../domain/calendar'
import { CARE_LABELS, careWeek, splitDeadline, type CareItem } from '../domain/cultureCare'
import { alertText, daysIn, logOf, logRow, newLog, statusOf, type CultureLine, type CultureLog } from '../domain/cultures'
import { useAction } from '../lib/useAction'
import { useCanWrite, useStorage } from '../storage/StorageProvider'
import { useCultures } from './useCultures'
import { useWorkingHours } from '../lib/workingHoursStore'

// Culture care as the day's work. Today lists every line in culture and
// spells out what each one needs; the calendar page lists the coming week.
// Ticking an item logs it on the line, which moves the rest of the plan
// along. None of this is a to-do record: it is worked out from the line, so
// it stops by itself when the line is frozen or discarded.

const niceDay = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })
const clock = (d: Date) => d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })

/** Brought forward from a day off: say from when. */
function Moved({ day }: { day: string }) {
  return <span className="care-moved"> · due {new Date(`${day}T12:00:00`).toLocaleDateString('en-GB', { weekday: 'short' })}, brought forward</span>
}

/** One line of care, with the button that logs it. A split opens the line, where the dilution is worked out. */
export function CareRow({ item, line, showName = true }: { item: CareItem; line: CultureLine; showName?: boolean }) {
  const { storage } = useStorage()
  const { canWrite } = useCanWrite('culture_log')
  const { busy, run } = useAction()
  const done = () =>
    run(async () => {
      const lot = item.kind === 'blood' ? line.blood_lot : item.kind === 'medium' ? line.medium_lot : null
      await storage.save('culture_log', logRow(newLog(line.id, item.kind === 'weekend' ? 'split' : item.kind, { lot })))
    })
  const label = CARE_LABELS[item.kind]
  return (
    <div className="row care-row">
      <span className={`care-dot care-${item.kind}`} aria-hidden="true" />
      <span className="grow">
        {showName ? (
          <>
            <Link to={`/cultures/${line.id}`} className="strong">
              {line.name}
            </Link>{' '}
            · {label}
          </>
        ) : (
          <span className="strong">{label}</span>
        )}
        {item.overdueSince && <span className="late"> · due since {niceDay(item.overdueSince)}</span>}
        {item.movedFrom && <Moved day={item.movedFrom} />}
      </span>
      {canWrite &&
        (item.kind === 'split' || item.kind === 'weekend' ? (
          <Link className="btn sm" to={`/cultures/${line.id}?log=${item.kind}`}>
            Log split
          </Link>
        ) : (
          <button className="btn sm" disabled={busy} onClick={() => void done()} aria-label={`${label} done for ${line.name}`}>
            Done
          </button>
        ))}
    </div>
  )
}

export function useCareWeek(days?: number) {
  const { lines, logs } = useCultures()
  const day = localToday()
  const hours = useWorkingHours()
  const items = useMemo(() => careWeek(lines, logs, day, new Date(), days, hours), [lines, logs, day, days, hours])
  return { lines, logs, items, day, hours }
}

/** The "Cultures" part of Today: every line in culture, and what each one needs today, spelled out. */
export function TodayCultures() {
  const { lines, logs, items, day, hours } = useCareWeek(1)
  const active = lines.filter((l) => l.status === 'active').sort((a, b) => a.name.localeCompare(b.name))
  if (!active.length) return null
  const now = new Date()
  const needs = (l: CultureLine) => items.some((i) => i.lineId === l.id) || expiries(l, logs, day, hours.days).length > 0 || splitToday(l, logs, now, day) !== null
  const needy = active.filter(needs)
  const fine = active.filter((l) => !needs(l))
  return (
    <section className="section today-cultures" aria-labelledby="s-cultures">
      <div className="row-between">
        <h2 className="h2" id="s-cultures">
          Cultures
        </h2>
        <span className="hint">{needy.length ? `${needy.length} of ${active.length} need you today` : `${active.length} in culture, all on schedule`}</span>
      </div>
      {needy.map((l) => {
        const split = splitToday(l, logs, now, day)
        return (
          <div className="care-line" key={l.id}>
            <div className="row care-line-head">
              <Link to={`/cultures/${l.id}`} className="strong grow">
                {l.name}
              </Link>
              <span className="num muted">Day {daysIn(l, day) ?? '—'}</span>
            </div>
            {items
              .filter((i) => i.lineId === l.id)
              .map((i) => (
                <CareRow key={`${i.kind}-${i.day}`} item={i} line={l} showName={false} />
              ))}
            {split && !items.some((i) => i.lineId === l.id && i.kind === 'split') && <div className="row hint">{split}</div>}
            {expiries(l, logs, day, hours.days).map((a) => (
              <div className="row" key={a.kind}>
                <span className={`tag ${a.level === 'expired' ? 'warn' : 'idle'}`}>{alertText(a)}</span>
              </div>
            ))}
          </div>
        )
      })}
      {fine.length > 0 && (
        <div className="row muted care-fine">
          <span className="grow">
            On schedule:{' '}
            {fine.map((l, i) => (
              <span key={l.id}>
                {i > 0 && ', '}
                <Link to={`/cultures/${l.id}`}>{l.name}</Link> <span className="num">(day {daysIn(l, day) ?? '—'})</span>
              </span>
            ))}
          </span>
        </div>
      )}
    </section>
  )
}

const expiries = (l: CultureLine, logs: CultureLog[], day: string, workDays?: number[]) => statusOf(l, logs, day, workDays).alerts.filter((a) => a.kind === 'blood_expiry' || a.kind === 'medium_expiry')

/** A note when the split deadline falls later today: the split item itself says what to do. */
function splitToday(l: CultureLine, logs: CultureLog[], now: Date, day: string): string | null {
  const d = splitDeadline(l, logOf(l.id, logs), now)
  if (d.state !== 'due' || d.reachedAlready) return null
  const at = d.at
  const atDay = `${at.getFullYear()}-${String(at.getMonth() + 1).padStart(2, '0')}-${String(at.getDate()).padStart(2, '0')}`
  return atDay === day ? `Reaches ${d.max} % around ${clock(at)}: split before then.` : null
}

/** The coming week of care for every line, by day. Shown with the to-dos. */
export function CareWeek() {
  const { lines, items, day } = useCareWeek()
  if (!lines.some((l) => l.status === 'active')) return null
  const days = Array.from({ length: 7 }, (_, i) => addDays(day, i))
  return (
    <section className="section" aria-labelledby="s-care">
      <div className="row-between">
        <h2 className="h2" id="s-care">
          Culture care · next 7 days
        </h2>
        <Link className="hint" to="/cultures">
          Cultures →
        </Link>
      </div>
      {items.length === 0 ? (
        <div className="row muted">Nothing planned. Set blood and medium intervals on a line to plan its care.</div>
      ) : (
        days
          .filter((d) => items.some((i) => i.day === d))
          .map((d) => (
            <div key={d} className="care-day">
              <div className="care-day-head">{d === day ? 'Today' : d === addDays(day, 1) ? 'Tomorrow' : niceDay(d)}</div>
              {items
                .filter((i) => i.day === d)
                .map((i) => {
                  const line = lines.find((l) => l.id === i.lineId)!
                  return d === day ? <CareRow key={`${i.lineId}-${i.kind}`} item={i} line={line} /> : <PlannedRow key={`${i.lineId}-${i.kind}`} item={i} line={line} />
                })}
            </div>
          ))
      )}
    </section>
  )
}

/** A later day's care: nothing to tick yet. */
export function PlannedRow({ item, line }: { item: CareItem; line: CultureLine }) {
  return (
    <div className="row care-row">
      <span className={`care-dot care-${item.kind}`} aria-hidden="true" />
      <span className="grow">
        <Link to={`/cultures/${line.id}`}>{line.name}</Link> · {CARE_LABELS[item.kind]}
        {item.movedFrom && <Moved day={item.movedFrom} />}
      </span>
    </div>
  )
}
