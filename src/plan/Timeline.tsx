import { useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'
import { createPortal } from 'react-dom'
import { addDays, dateOf } from '../domain/calendar'
import { clock, dayIndex, formatMinutes, LUNCH_FROM, LUNCH_MIN, LUNCH_TO, lunchBreaks, protocolTimeline, toMinutes, waitMinutes, workMinutes, type Lunch, type Timeline, type TimelineItem } from '../domain/schedule'
import type { Module } from '../domain/modules'
import { useWorkingHours } from '../lib/workingHoursStore'

// The timeline at the top of a protocol or an experiment: one bar per day,
// stacked, across the working day (Settings → Working hours). Work that starts
// earlier or runs later widens the bar and that stretch is marked. Hands-on
// work is solid, timers and incubations are hatched, and anything that runs
// side by side gets its own lane in the bar so nothing hides anything else.
//
// In the builder the blocks can be dragged: the body moves a step (into an
// incubation, to work during it), the right edge changes how long it takes.

const DAY = 24 * 60
const SNAP = 5
const LANE_PX = 26
const PROTOCOL_COLOURS = ['var(--signal)', 'var(--k-reagent)', 'var(--k-checklist)', 'var(--k-table)', 'var(--k-calc)', 'var(--k-plate)']

/** Whole days from one local day to another, for "2 days ahead". */
function daysBetweenDays(from: string, to: string): string {
  const n = Math.round((dateOf(to).getTime() - dateOf(from).getTime()) / 86_400_000)
  return n === 1 ? '1 day' : `${n} days`
}

export const niceDay = (day: string) => dateOf(day).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })

export interface TimelineEdit {
  /** The step's block moved: `shift` is minutes from where it would start on its own. */
  onMove: (item: TimelineItem, shift: number) => void
  /** A block's bottom edge was dragged: hands-on estimate, timer or incubation length. */
  onResize: (item: TimelineItem, minutes: number) => void
  /** A day's start time was changed (`day` indexes Timeline.days). */
  onDayStart?: (day: number, hhmm: string | null) => void
  /** A block was clicked: show the step it belongs to. */
  onOpen?: (item: TimelineItem) => void
  /** Puts every moved step back where it would start on its own. */
  onReset?: () => void
}

interface Block {
  item: TimelineItem | null
  lunch?: Lunch
  /** Minutes from the column's midnight. */
  start: number
  end: number
  clipped: boolean
  lane: number
  lanes: number
}

/** Side-by-side lanes for blocks that overlap (as drawn), like the calendar. */
function laneOut(blocks: Omit<Block, 'lane' | 'lanes'>[], minMinutes: number): Block[] {
  const sorted = blocks.map((b) => ({ ...b, drawnEnd: Math.max(b.end, b.start + minMinutes) })).sort((a, b) => a.start - b.start || b.drawnEnd - a.drawnEnd)
  const out: Block[] = []
  let cluster: (Block & { drawnEnd: number })[] = []
  let clusterEnd = -Infinity
  const close = () => {
    const n = Math.max(1, ...cluster.map((p) => p.lane + 1))
    for (const p of cluster) out.push({ ...p, lanes: n })
    cluster = []
  }
  for (const b of sorted) {
    if (b.start >= clusterEnd && cluster.length) close()
    const busy = new Set(cluster.filter((p) => p.drawnEnd > b.start).map((p) => p.lane))
    let lane = 0
    while (busy.has(lane)) lane++
    cluster.push({ ...b, lane, lanes: 1 })
    clusterEnd = Math.max(clusterEnd, b.drawnEnd)
  }
  if (cluster.length) close()
  return out
}

const TIP_W = 250
/** Where the hover card goes: beside the block, on whichever side has room, inside the window. */
function tipAt(id: string, el: HTMLElement) {
  const r = el.getBoundingClientRect()
  const x = Math.max(8, Math.min(r.left, window.innerWidth - TIP_W - 8))
  const below = r.bottom + 170 < window.innerHeight
  return { id, x, y: below ? r.bottom + 6 : r.top - 6, flip: !below }
}

type Drag = { item: TimelineItem; mode: 'move' | 'resize'; x: number; perMinute: number; delta: number; moved: boolean }

export function TimelineView({
  timeline,
  startDay,
  showProtocols = false,
  emptyHint,
  edit,
  bookings = [],
}: {
  timeline: Timeline
  startDay?: string | null
  showProtocols?: boolean
  emptyHint?: string
  edit?: TimelineEdit
  /** Kit to book before the work starts, shown on a line of its own above day one (V2.10.0). */
  bookings?: { title: string; due: string | null; done: boolean }[]
}) {
  const [drag, setDrag] = useState<Drag | null>(null)
  const dragRef = useRef<Drag | null>(null)
  const [hover, setHover] = useState<{ id: string; x: number; y: number; flip: boolean } | null>(null)
  const lunches = useMemo(() => lunchBreaks(timeline), [timeline])
  const hours = useWorkingHours()

  if (!timeline.days.length) return <p className="hint">{emptyHint ?? 'Nothing to put on a timeline yet.'}</p>

  // What a block looks like while it is being dragged.
  const live = (i: TimelineItem): { start: number; minutes: number } => {
    if (!drag || drag.item.stepKey !== i.stepKey || drag.item.protocol !== i.protocol) return { start: i.start, minutes: i.minutes }
    if (drag.mode === 'move') {
      const floor = drag.item.floor ?? -Infinity
      const d = Math.max(floor - drag.item.start, drag.delta)
      return { start: i.start + d, minutes: i.minutes }
    }
    if (i.kind !== drag.item.kind) {
      // Whatever follows the resized block moves with its end.
      const order = ['step', 'timer', 'wait']
      return order.indexOf(i.kind) > order.indexOf(drag.item.kind) ? { start: i.start + Math.max(-drag.item.minutes, drag.delta), minutes: i.minutes } : { start: i.start, minutes: i.minutes }
    }
    return { start: i.start, minutes: Math.max(0, i.minutes + drag.delta) }
  }

  // One bar per calendar day, holding every protocol's work on it.
  const dayNos = [...new Set([...timeline.days.map((d) => dayIndex(d.start)), ...timeline.items.filter((i) => i.kind === 'step').map((i) => dayIndex(i.start))])].sort((a, b) => a - b)
  const rows = dayNos.map((n) => {
    const midnight = n * DAY
    const days = timeline.days.map((d, i) => ({ d, i })).filter(({ d }) => dayIndex(d.start) === n)
    const items = timeline.items.filter((i) => dayIndex(i.start) === n)
    const lunch = lunches.find((l) => l.day === n)
    return { n, midnight, days, items, lunch }
  })

  // One clock for every bar: the working day, widened to whole hours when
  // work starts earlier or runs later. Incubations may run off the end.
  const workFrom = toMinutes(hours.start) ?? 9 * 60
  const workTo = Math.max(workFrom + 60, toMinutes(hours.end) ?? 18 * 60)
  let first = workFrom
  let last = workTo
  for (const r of rows) {
    for (const { d } of r.days) first = Math.min(first, d.start - r.midnight)
    for (const i of r.items) {
      const s = i.start - r.midnight
      first = Math.min(first, s)
      if (i.kind !== 'wait') last = Math.max(last, s + i.minutes)
    }
    for (const { d } of r.days) last = Math.max(last, d.workEnd - r.midnight)
  }
  const from = Math.max(0, Math.floor(first / 60) * 60)
  const to = Math.min(DAY, Math.ceil(last / 60) * 60)
  const span = to - from
  const pct = (m: number) => `${((m - from) / span) * 100}%`
  const every = span > 14 * 60 ? 180 : span > 9 * 60 ? 120 : 60
  const ticks: number[] = []
  for (let t = Math.ceil(from / every) * every; t <= to; t += every) ticks.push(t)

  const work = workMinutes(timeline)
  const wait = waitMinutes(timeline)
  const moved = timeline.items.some((i) => i.kind === 'step' && i.shift)
  const missing = lunches.filter((l) => l.start === null)
  const rowName = (r: (typeof rows)[number]) => {
    const labels = r.days.map(({ d }) => [showProtocols ? d.protocolName : '', d.label || (timeline.days.some((x) => x.label) ? (d.dayNo >= 1 ? `Day ${d.dayNo}` : 'Start') : '')].filter(Boolean).join(' · ')).filter(Boolean)
    return labels.join(' + ') || `Day ${r.n + 1}`
  }
  // Work outside the working day, per bar: "starts 08:00", "runs to 19:30".
  const outside = rows.flatMap((r) => {
    const steps = r.items.filter((i) => i.kind !== 'wait')
    if (!steps.length) return []
    const s = Math.min(...steps.map((i) => i.start - r.midnight))
    const e = Math.max(...steps.map((i) => i.start - r.midnight + i.minutes))
    const bits = [s < workFrom ? `starts ${clock(s)}` : '', e > workTo ? `runs to ${clock(e)}` : ''].filter(Boolean)
    return bits.length ? [`${rowName(r)} ${bits.join(' and ')}`] : []
  })

  // ------------------------------------------------------------ dragging

  const begin = (e: PointerEvent<HTMLElement>, item: TimelineItem, mode: Drag['mode']) => {
    if (!edit || e.button !== 0) return
    e.stopPropagation()
    e.preventDefault()
    ;(e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId)
    const track = (e.currentTarget as HTMLElement).closest('.tl-track')
    const width = track?.getBoundingClientRect().width || 600
    const d = { item, mode, x: e.clientX, perMinute: width / span, delta: 0, moved: false }
    dragRef.current = d
    setDrag(d)
  }
  const track = (e: PointerEvent<HTMLElement>) => {
    const d = dragRef.current
    if (!d) return
    const delta = Math.round((e.clientX - d.x) / d.perMinute / SNAP) * SNAP
    const next = { ...d, delta, moved: d.moved || Math.abs(e.clientX - d.x) > 3 }
    dragRef.current = next
    setDrag(next)
  }
  const end = () => {
    const d = dragRef.current
    dragRef.current = null
    setDrag(null)
    if (!d || !edit) return
    if (!d.moved) return edit.onOpen?.(d.item)
    if (!d.delta) return
    if (d.mode === 'move') {
      const start = Math.max(d.item.floor ?? -Infinity, d.item.start + d.delta)
      edit.onMove(d.item, start - (d.item.natural ?? d.item.start))
    } else edit.onResize(d.item, Math.max(SNAP, d.item.minutes + d.delta))
  }
  /** Arrow keys move a focused step by 5 min; with Shift they change its length. */
  const key = (e: KeyboardEvent<HTMLElement>, item: TimelineItem) => {
    if (!edit) return
    if (e.key === 'Enter') return edit.onOpen?.(item)
    const back = e.key === 'ArrowLeft' || e.key === 'ArrowUp'
    const on = e.key === 'ArrowRight' || e.key === 'ArrowDown'
    if (!back && !on) return
    e.preventDefault()
    const step = back ? -SNAP : SNAP
    if (e.shiftKey) edit.onResize(item, Math.max(SNAP, item.minutes + step))
    else if (item.kind === 'step') edit.onMove(item, Math.max(item.floor ?? -Infinity, item.start + step) - (item.natural ?? item.start))
  }

  return (
    <div className={`tl${drag ? ' dragging' : ''}`} role="group" aria-label="Timeline">
      <div className="tl-sum">
        <span>
          <b className="num">{dayNos.length}</b> day{dayNos.length === 1 ? '' : 's'}
        </span>
        <span>
          <b className="num">{formatMinutes(work)}</b> hands-on
        </span>
        {wait > 0 && (
          <span>
            <b className="num">{formatMinutes(wait)}</b> timers & incubation
          </span>
        )}
        {timeline.unknown > 0 && (
          <span className="tl-unknown">
            {timeline.unknown} step{timeline.unknown === 1 ? '' : 's'} without a time
          </span>
        )}
        {edit?.onReset && moved && (
          <span className="tl-tools">
            <button type="button" className="linkbtn" onClick={edit.onReset}>
              Put moved steps back
            </button>
          </span>
        )}
      </div>
      {outside.length > 0 && (
        <p className="tl-note out" role="note">
          Outside your working hours ({hours.start}–{hours.end}): {outside.join('; ')}.
        </p>
      )}
      {missing.length > 0 && (
        <p className="tl-note" role="note">
          No {LUNCH_MIN} min gap for lunch between {LUNCH_FROM} and {LUNCH_TO} on {missing.map((l) => rowName(rows.find((r) => r.n === l.day)!)).join(', ')}.{' '}
          {edit ? 'Drag a step into an incubation to make room, or plan lunch around it.' : 'Plan lunch before or after.'}
        </p>
      )}

      {bookings.length > 0 && (
        <div className="tl-booking" role="note">
          <span className="tl-booking-lbl">Booking</span>
          <span className="tl-booking-items">
            {bookings
              .slice()
              .sort((a, b) => (a.due ?? '').localeCompare(b.due ?? ''))
              .map((b) => (
                <span key={`${b.title}-${b.due}`} className={`tl-book${b.done ? ' done' : ''}`}>
                  <b>{b.title}</b>
                  {b.due ? ` · ${niceDay(b.due)}` : ''}
                  {b.due && startDay && b.due < startDay ? ` (${daysBetweenDays(b.due, startDay)} ahead)` : ''}
                </span>
              ))}
          </span>
        </div>
      )}

      <div className="tl-rows">
        <div className="tl-row tl-axis" aria-hidden="true">
          <span />
          <div className="tl-track">
            {ticks.map((t) => (
              <span key={t} className="tl-tick num" style={{ left: pct(t) }}>
                {/* On the phone the hours read 09, not 09:00, so they do not run into each other. */}
                <span className="tl-tick-long">{clock(t)}</span>
                <span className="tl-tick-short">{clock(t).slice(0, 2)}</span>
              </span>
            ))}
          </div>
        </div>
        {rows.map((r) => {
          const date = startDay ? addDays(startDay, r.n) : null
          const firstDay = r.days[0]
          const raw: Omit<Block, 'lane' | 'lanes'>[] = r.items.map((i) => {
            const v = live(i)
            const s = v.start - r.midnight
            const e = s + v.minutes
            return { item: i, start: Math.max(from, s), end: Math.min(to, e), clipped: e > to }
          })
          if (r.lunch?.start != null && !drag) {
            const s = r.lunch.start - r.midnight
            raw.push({ item: null, lunch: r.lunch, start: s, end: s + r.lunch.minutes, clipped: false })
          }
          const blocks = laneOut(raw, 1)
          const lanes = Math.max(1, ...blocks.map((b) => b.lane + 1))
          return (
            <div className="tl-row" key={r.n}>
              <div className="tl-label">
                <strong className="ellipsis">{rowName(r)}</strong>
                {firstDay && edit?.onDayStart ? (
                  <label className="tl-start">
                    <span>{date ? niceDay(date) : 'Starts'}</span>
                    <input
                      type="time"
                      className="input sm num"
                      step={300}
                      aria-label={`Start time, ${rowName(r)}`}
                      value={clock(firstDay.d.start)}
                      onChange={(e) => toMinutes(e.target.value) !== null && edit.onDayStart!(firstDay.i, e.target.value)}
                    />
                  </label>
                ) : (
                  <span className="muted small num">
                    {date ? `${niceDay(date)} · ` : ''}
                    {firstDay ? `${clock(firstDay.d.start)}–${clock(Math.max(firstDay.d.workEnd, firstDay.d.start))}` : ''}
                  </span>
                )}
              </div>
              <div className="tl-track" style={{ height: lanes * LANE_PX + 4 }}>
                {from < workFrom && <span className="tl-off" style={{ left: 0, width: pct(workFrom) }} aria-hidden="true" />}
                {to > workTo && <span className="tl-off" style={{ left: pct(workTo), right: 0 }} aria-hidden="true" />}
                {ticks.map((t) => (
                  <span key={t} className="tl-grid" style={{ left: pct(t) }} aria-hidden="true" />
                ))}
                {blocks.map((b, k) => {
                  const style = { left: pct(b.start), width: `max(6px, calc(${((b.end - b.start) / span) * 100}% - 2px))`, top: 2 + b.lane * LANE_PX, height: LANE_PX - 3 }
                  if (!b.item) {
                    const lid = `lunch-${r.n}`
                    return (
                      <div
                        key={`lunch${k}`}
                        className="tl-block lunch"
                        style={style}
                        onPointerEnter={(e) => setHover(tipAt(lid, e.currentTarget))}
                        onPointerLeave={() => setHover((h) => (h?.id === lid ? null : h))}
                      >
                        <span className="tl-title">Lunch</span>
                        {hover?.id === lid &&
                          createPortal(
                            <span className="tl-tip" role="tooltip" style={{ left: hover.x, top: hover.y, transform: hover.flip ? 'translateY(-100%)' : undefined }}>
                              <span className="eyebrow">Suggested</span>
                              <strong>Lunch</strong>
                              <span className="num">
                                {clock(b.start)}–{clock(b.end)}
                              </span>
                              {b.lunch?.during && <span className="muted">While it incubates</span>}
                            </span>,
                            document.body,
                          )}
                      </div>
                    )
                  }
                  const i = b.item
                  const v = live(i)
                  const id = `${i.protocol}-${i.stepKey}-${i.kind}`
                  const colour = PROTOCOL_COLOURS[i.protocol % PROTOCOL_COLOURS.length]
                  const what = i.kind === 'step' ? `Step ${i.step}` : i.kind === 'timer' ? `Timer · step ${i.step}` : `Incubation · step ${i.step}`
                  const length = i.kind === 'step' && !v.minutes ? 'no time yet' : formatMinutes(v.minutes)
                  const canMove = !!edit && i.kind === 'step'
                  const title = i.kind === 'wait' ? i.label || 'Incubation' : i.label
                  const s = v.start - r.midnight
                  const outsideHours = i.kind !== 'wait' && (s < workFrom || s + v.minutes > workTo)
                  return (
                    <div
                      key={id}
                      className={`tl-block ${i.kind}${!i.known ? ' unknown' : ''}${b.clipped ? ' clipped' : ''}${canMove ? ' movable' : ''}${outsideHours ? ' late' : ''}${drag?.item === i ? ' active' : ''}`}
                      style={{ ...style, ['--k' as string]: i.kind === 'wait' ? 'var(--k-incub)' : colour }}
                      tabIndex={edit ? 0 : -1}
                      role={edit ? 'button' : undefined}
                      aria-label={`${what}: ${title}, ${clock(v.start)}, ${length}`}
                      onPointerDown={canMove ? (e) => begin(e, i, 'move') : undefined}
                      onClick={edit && !canMove ? () => edit.onOpen?.(i) : undefined}
                      onPointerMove={track}
                      onPointerUp={end}
                      onPointerCancel={end}
                      onKeyDown={(e) => key(e, i)}
                      onPointerEnter={(e) => setHover(tipAt(id, e.currentTarget))}
                      onPointerLeave={() => setHover((h) => (h?.id === id ? null : h))}
                      onFocus={(e) => setHover(tipAt(id, e.currentTarget))}
                      onBlur={() => setHover((h) => (h?.id === id ? null : h))}
                    >
                      <span className="tl-title">
                        {i.kind === 'timer' ? '⏱ ' : i.kind === 'wait' ? '◷ ' : ''}
                        {title}
                      </span>
                      {i.kind === 'step' && <span className="tl-no num">{i.step}</span>}
                      {b.clipped && <span className="tl-more num">{formatMinutes(v.minutes)} →</span>}
                      {hover?.id === id &&
                        !drag &&
                        createPortal(
                          <span className="tl-tip" role="tooltip" style={{ left: hover.x, top: hover.y, transform: hover.flip ? 'translateY(-100%)' : undefined }}>
                            <span className="eyebrow">{what}</span>
                            <strong>{title}</strong>
                            <span className="num">
                              {clock(v.start)}–{clock(v.start + v.minutes)} · {length}
                            </span>
                            {i.kind === 'step' && i.shift ? (
                              <span className="muted">
                                Moved {i.shift > 0 ? '+' : '−'}
                                {formatMinutes(Math.abs(i.shift))} from its own start
                              </span>
                            ) : null}
                            {outsideHours && <span className="tl-tip-late">Outside your working hours</span>}
                            {i.kind !== 'step' && <span className="muted">Not counted as hands-on time</span>}
                            {edit && <span className="muted">{i.kind === 'step' ? 'Drag to move, drag the right edge to change its length. Click to open.' : 'Drag the right edge to change its length.'}</span>}
                          </span>,
                          document.body,
                        )}
                      {edit && !b.clipped && <span className="tl-resize" aria-hidden="true" onPointerDown={(e) => begin(e, i, 'resize')} onPointerMove={track} onPointerUp={end} onPointerCancel={end} />}
                    </div>
                  )
                })}
              </div>
            </div>
          )
        })}
      </div>
      <div className="tl-legend" aria-hidden="true">
        <span className="tl-key step">Hands-on</span>
        <span className="tl-key timer">Timer</span>
        <span className="tl-key wait">Incubation</span>
        <span className="tl-key lunch">Lunch</span>
        {(from < workFrom || to > workTo) && <span className="tl-key off">Outside working hours</span>}
      </div>
    </div>
  )
}

const OPEN_KEY = 'axolotl:timeline-open'

/** A protocol on its own, starting on day one at 10:00 or whatever it says. The whole header opens and closes it. */
export function ProtocolTimeline({ modules, name, edit }: { modules: Module[]; name: string; edit?: TimelineEdit }) {
  const timeline = useMemo(() => protocolTimeline({ name, modules }, 0), [modules, name])
  const [open, setOpen] = useState(() => {
    try {
      return localStorage.getItem(OPEN_KEY) !== '0'
    } catch {
      return true
    }
  })
  if (!timeline.items.length) return null
  const toggle = () => {
    setOpen(!open)
    try {
      localStorage.setItem(OPEN_KEY, open ? '0' : '1')
    } catch {
      // private window: it just won't be remembered
    }
  }
  const work = workMinutes(timeline)
  return (
    <section className={`tl-box${open ? ' open' : ''}`}>
      <button type="button" className="tl-boxhead" aria-expanded={open} onClick={toggle}>
        <span aria-hidden="true">{open ? '▾' : '▸'}</span>
        <span className="eyebrow">Timeline</span>
        {!open && <span className="muted small num">{formatMinutes(work)} hands-on</span>}
      </button>
      {open && <TimelineView timeline={timeline} edit={edit} />}
    </section>
  )
}
