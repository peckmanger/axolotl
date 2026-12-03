import { addDays, dateOf } from '../domain/calendar'
import { clock, dayIndex, formatMinutes, protocolTimeline, workMinutes, type Timeline } from '../domain/schedule'
import type { Module } from '../domain/modules'

// The overview at the top of a protocol or an experiment: one bar per day,
// steps as blocks along a shared clock, waiting hatched. A wait that runs past
// the end of the bar is clipped and says how long it goes on.

const H = 60
const DAY = 24 * H

const niceDay = (day: string) => dateOf(day).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })

export function TimelineView({ timeline, startDay, showProtocols = false, emptyHint }: { timeline: Timeline; startDay?: string | null; showProtocols?: boolean; emptyHint?: string }) {
  if (!timeline.days.length) return <p className="hint">{emptyHint ?? 'Nothing to put on a timeline yet.'}</p>
  // One clock for every row, so the days line up: from the earliest start to
  // the latest end of hands-on work, in whole hours, at least six of them.
  const starts = timeline.days.map((d) => d.start - dayIndex(d.start) * DAY)
  const ends = timeline.days.map((d) => Math.max(d.workEnd, d.start + 30) - dayIndex(d.start) * DAY)
  let from = Math.floor(Math.min(...starts) / H) * H
  let to = Math.ceil(Math.max(...ends) / H) * H
  if (to - from < 6 * H) to = Math.min(DAY, from + 6 * H)
  if (to - from < 6 * H) from = Math.max(0, to - 6 * H)
  const span = to - from
  const ticks: number[] = []
  const every = span > 12 * H ? 3 * H : span > 7 * H ? 2 * H : H
  for (let t = Math.ceil(from / every) * every; t <= to; t += every) ticks.push(t)

  const work = workMinutes(timeline)
  const wait = timeline.items.filter((i) => i.kind === 'wait').reduce((s, i) => s + i.minutes, 0)
  const nDays = new Set(timeline.days.map((d) => dayIndex(d.start))).size

  return (
    <div className="tl" role="group" aria-label="Timeline">
      <div className="tl-sum">
        <span>
          <b className="num">{nDays}</b> day{nDays === 1 ? '' : 's'}
        </span>
        <span>
          <b className="num">{formatMinutes(work)}</b> hands-on
        </span>
        {wait > 0 && (
          <span>
            <b className="num">{formatMinutes(wait)}</b> waiting
          </span>
        )}
        {timeline.unknown > 0 && (
          <span className="tl-unknown">
            {timeline.unknown} step{timeline.unknown === 1 ? '' : 's'} without an estimate
          </span>
        )}
      </div>
      <div className="tl-rows">
        <div className="tl-axis" aria-hidden="true">
          <span />
          <div className="tl-track">
            {ticks.map((t) => (
              <span key={t} className="tl-tick num" style={{ left: `${((t - from) / span) * 100}%` }}>
                {clock(t)}
              </span>
            ))}
          </div>
        </div>
        {timeline.days.map((d, di) => {
          const midnight = dayIndex(d.start) * DAY
          const items = timeline.items.filter((i) => i.day === di)
          const date = startDay ? addDays(startDay, dayIndex(d.start)) : null
          const name = [showProtocols ? d.protocolName : '', d.label || (timeline.days.length === 1 ? 'The day' : '')].filter(Boolean).join(' · ')
          return (
            <div className="tl-row" key={di}>
              <div className="tl-label">
                <strong className="ellipsis">{name || `Day ${dayIndex(d.start) + 1}`}</strong>
                <span className="muted small num">
                  {date ? `${niceDay(date)} · ` : dayIndex(d.start) > 0 ? `+${dayIndex(d.start)} d · ` : ''}
                  {clock(d.start)}–{clock(Math.max(d.workEnd, d.start))}
                </span>
              </div>
              <div className="tl-track">
                {items.map((i, k) => {
                  const a = Math.max(from, i.start - midnight)
                  const b = Math.min(to, i.start - midnight + i.minutes)
                  const clipped = i.start - midnight + i.minutes > to
                  if (!i.minutes) return <span key={k} className="tl-pin" style={{ left: `${((a - from) / span) * 100}%` }} title={`Step ${i.step}: ${i.label} · no estimate`} />
                  if (b <= a) return null
                  return (
                    <span
                      key={k}
                      className={`tl-seg ${i.kind}${clipped ? ' clipped' : ''}`}
                      style={{ left: `${((a - from) / span) * 100}%`, width: `${((b - a) / span) * 100}%` }}
                      title={`${i.kind === 'wait' ? 'Waiting' : `Step ${i.step}`}: ${i.label} · ${clock(i.start)} · ${formatMinutes(i.minutes)}`}
                    >
                      {i.kind === 'wait' && clipped ? <em className="num">{formatMinutes(i.minutes)} →</em> : null}
                    </span>
                  )
                })}
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}

/** A protocol on its own, starting on day one at 10:00 or whatever it says. */
export function ProtocolTimeline({ modules, name }: { modules: Module[]; name: string }) {
  const timeline = protocolTimeline({ name, modules }, 0)
  if (!timeline.items.length) return null
  return (
    <details className="tl-box" open>
      <summary className="eyebrow">Timeline</summary>
      <TimelineView timeline={timeline} />
    </details>
  )
}
