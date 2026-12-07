import { useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'
import { createPortal } from 'react-dom'
import { addDays, dateOf } from '../domain/calendar'
import { clock, dayIndex, formatMinutes, LUNCH_FROM, LUNCH_MIN, LUNCH_TO, lunchBreaks, protocolTimeline, toMinutes, waitMinutes, workMinutes, type Lunch, type Timeline, type TimelineItem } from '../domain/schedule'
import type { Module } from '../domain/modules'

// The timeline at the top of a protocol or an experiment, drawn like the
// calendar's day view: one column per day, time running down, each step a
// block from its start to its end. Hands-on work is solid, timers and
// incubations are hatched, and anything that runs side by side gets its own
// lane so nothing hides anything else.
//
// In the builder the blocks can be dragged: the body moves a step (up into an
// incubation to work during it), the bottom edge changes how long it takes.

const DAY = 24 * 60
const SNAP = 5
/** Shortest block drawn, in px: one line of text. Shorter steps are drawn this tall and laid out as such. */
const MIN_PX = 18
const SCALES = [48, 72, 96, 144, 192]
const PROTOCOL_COLOURS = ['var(--signal)', 'var(--k-reagent)', 'var(--k-checklist)', 'var(--k-table)', 'var(--k-calc)', 'var(--k-plate)']

const niceDay = (day: string) => dateOf(day).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })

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
  const flip = r.right + 8 + TIP_W > window.innerWidth
  return { id, x: flip ? r.left - 8 : r.right + 8, y: Math.max(8, Math.min(r.top, window.innerHeight - 160)), flip }
}

type Drag = { item: TimelineItem; mode: 'move' | 'resize'; y: number; delta: number; moved: boolean }

export function TimelineView({
  timeline,
  startDay,
  showProtocols = false,
  emptyHint,
  edit,
}: {
  timeline: Timeline
  startDay?: string | null
  showProtocols?: boolean
  emptyHint?: string
  edit?: TimelineEdit
}) {
  const [drag, setDrag] = useState<Drag | null>(null)
  const dragRef = useRef<Drag | null>(null)
  const [hover, setHover] = useState<{ id: string; x: number; y: number; flip: boolean } | null>(null)
  const lunches = useMemo(() => lunchBreaks(timeline), [timeline])

  // Steps keep their length; the shortest decides how far the view zooms in
  // by default, so even a 5 min step has room for its name.
  const shortest = Math.min(60, ...timeline.items.filter((i) => i.minutes > 0).map((i) => i.minutes))
  const auto = SCALES.find((s) => (shortest / 60) * s >= MIN_PX + 2) ?? SCALES[SCALES.length - 1]
  const [zoom, setZoom] = useState<number | null>(null)
  const hour = zoom ?? auto
  const px = (minutes: number) => (minutes / 60) * hour
  const minMinutes = (MIN_PX / hour) * 60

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

  // One column per calendar day, holding every protocol's work on it.
  const dayNos = [...new Set([...timeline.days.map((d) => dayIndex(d.start)), ...timeline.items.filter((i) => i.kind === 'step').map((i) => dayIndex(i.start))])].sort((a, b) => a - b)
  const columns = dayNos.map((n) => {
    const midnight = n * DAY
    const days = timeline.days.map((d, i) => ({ d, i })).filter(({ d }) => dayIndex(d.start) === n)
    const items = timeline.items.filter((i) => dayIndex(i.start) === n)
    const lunch = lunches.find((l) => l.day === n)
    return { n, midnight, days, items, lunch }
  })

  // One clock for every column: from the earliest start to the end of the
  // latest work (and lunch), with incubations shown for up to 3 h after that.
  let from = DAY
  let to = 0
  for (const c of columns) {
    for (const { d } of c.days) from = Math.min(from, d.start - c.midnight)
    for (const i of c.items) {
      const s = i.start - c.midnight
      from = Math.min(from, s)
      if (i.kind !== 'wait') to = Math.max(to, s + Math.max(i.minutes, minMinutes))
    }
    for (const { d } of c.days) to = Math.max(to, d.workEnd - c.midnight, d.start - c.midnight + 30)
    if (c.lunch?.start != null) to = Math.max(to, c.lunch.start - c.midnight + c.lunch.minutes)
  }
  const workTo = to
  for (const c of columns) for (const i of c.items) if (i.kind === 'wait') to = Math.max(to, Math.min(i.start - c.midnight + i.minutes, workTo + 180))
  from = Math.max(0, Math.floor(from / 60) * 60)
  to = Math.min(DAY, Math.ceil(to / 60) * 60)
  if (to - from < 4 * 60) to = Math.min(DAY, from + 4 * 60)
  const hours: number[] = []
  for (let h = from; h <= to; h += 60) hours.push(h)

  const work = workMinutes(timeline)
  const wait = waitMinutes(timeline)
  const moved = timeline.items.some((i) => i.kind === 'step' && i.shift)
  const missing = lunches.filter((l) => l.start === null)
  const dayName = (n: number) => {
    const c = columns.find((x) => x.n === n)
    return c?.days.map(({ d }) => d.label).find(Boolean) || `Day ${n + 1}`
  }

  // ------------------------------------------------------------ dragging

  const begin = (e: PointerEvent<HTMLElement>, item: TimelineItem, mode: Drag['mode']) => {
    if (!edit || e.button !== 0) return
    e.stopPropagation()
    e.preventDefault()
    ;(e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId)
    const d = { item, mode, y: e.clientY, delta: 0, moved: false }
    dragRef.current = d
    setDrag(d)
  }
  const track = (e: PointerEvent<HTMLElement>) => {
    const d = dragRef.current
    if (!d) return
    const raw = ((e.clientY - d.y) / hour) * 60
    const delta = Math.round(raw / SNAP) * SNAP
    const next = { ...d, delta, moved: d.moved || Math.abs(e.clientY - d.y) > 3 }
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
    if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return
    e.preventDefault()
    const step = e.key === 'ArrowUp' ? -SNAP : SNAP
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
        <span className="tl-tools">
          {edit?.onReset && moved && (
            <button type="button" className="linkbtn" onClick={edit.onReset}>
              Put moved steps back
            </button>
          )}
          <span className="tl-zoom" role="group" aria-label="Zoom">
            <button type="button" className="iconbtn" aria-label="Zoom out" disabled={hour <= SCALES[0]} onClick={() => setZoom(SCALES[Math.max(0, SCALES.indexOf(hour) - 1)] ?? SCALES[0])}>
              −
            </button>
            <button type="button" className="iconbtn" aria-label="Zoom in" disabled={hour >= SCALES[SCALES.length - 1]} onClick={() => setZoom(SCALES[Math.min(SCALES.length - 1, SCALES.indexOf(hour) + 1)])}>
              +
            </button>
          </span>
        </span>
      </div>
      {missing.length > 0 && (
        <p className="tl-note" role="note">
          <span aria-hidden="true">🍽</span> No {LUNCH_MIN} min gap for lunch between {LUNCH_FROM} and {LUNCH_TO} on {missing.map((l) => dayName(l.day)).join(', ')}.{' '}
          {edit ? 'Drag a step into an incubation to make room, or plan lunch around it.' : 'Plan lunch before or after.'}
        </p>
      )}

      <div className="tl-scroll">
        <div className="tl-grid" style={{ ['--cols' as string]: columns.length }}>
          <div className="tl-corner" />
          {columns.map((c) => {
            const date = startDay ? addDays(startDay, c.n) : null
            const labels = c.days.map(({ d }) => [showProtocols ? d.protocolName : '', d.label || (timeline.days.some((x) => x.label) ? (d.dayNo >= 1 ? `Day ${d.dayNo}` : 'Start') : '')].filter(Boolean).join(' · ')).filter(Boolean)
            const first = c.days[0]
            return (
              <div className="tl-head" key={c.n}>
                <strong className="ellipsis">{labels.join(' + ') || `Day ${c.n + 1}`}</strong>
                {date ? <span className="muted small num">{niceDay(date)}</span> : labels.length > 0 && c.n > 0 ? <span className="muted small num">+{c.n} d</span> : null}
                {first && edit?.onDayStart ? (
                  <label className="tl-start">
                    <span>Starts</span>
                    <input
                      type="time"
                      className="input sm num"
                      step={300}
                      aria-label={`Start time, ${labels[0] || `day ${c.n + 1}`}`}
                      value={clock(first.d.start)}
                      onChange={(e) => toMinutes(e.target.value) !== null && edit.onDayStart!(first.i, e.target.value)}
                    />
                  </label>
                ) : first ? (
                  <span className="muted small num">
                    {clock(first.d.start)}–{clock(Math.max(first.d.workEnd, first.d.start))}
                  </span>
                ) : null}
              </div>
            )
          })}

          <div className="tl-gutter" style={{ height: px(to - from) }} aria-hidden="true">
            {hours.map((h) => (
              <span key={h} className="tl-hour num" style={{ top: px(h - from) }}>
                {clock(h)}
              </span>
            ))}
          </div>
          {columns.map((c) => {
            const raw: Omit<Block, 'lane' | 'lanes'>[] = c.items.map((i) => {
              const v = live(i)
              const s = v.start - c.midnight
              const e = s + v.minutes
              return { item: i, start: Math.max(from, s), end: Math.min(to, e), clipped: e > to }
            })
            if (c.lunch?.start != null && !drag) {
              const s = c.lunch.start - c.midnight
              raw.push({ item: null, lunch: c.lunch, start: s, end: s + c.lunch.minutes, clipped: false })
            }
            const blocks = laneOut(raw, minMinutes)
            const lunchBand = [toMinutes(LUNCH_FROM)!, toMinutes(LUNCH_TO)!]
            return (
              <div className="tl-col" key={c.n} style={{ height: px(to - from), ['--hour' as string]: `${hour}px`, backgroundPositionY: `${-px(from % 60)}px` }}>
                {c.lunch && <div className="tl-lunchband" style={{ top: px(Math.max(from, lunchBand[0]) - from), height: px(Math.max(0, Math.min(to, lunchBand[1]) - Math.max(from, lunchBand[0]))) }} aria-hidden="true" />}
                {blocks.map((b, k) => {
                  const style = {
                    top: px(b.start - from),
                    height: Math.max(MIN_PX, px(b.end - b.start)) - 2,
                    left: `calc(${(b.lane / b.lanes) * 100}% + 3px)`,
                    width: `calc(${100 / b.lanes}% - 6px)`,
                  }
                  if (!b.item) {
                    return (
                      <div key={`lunch${k}`} className="tl-block lunch" style={style}>
                        <span className="tl-time num">
                          {clock(b.start)}–{clock(b.end)}
                        </span>
                        <span className="tl-title">Lunch</span>
                        <span className="tl-sub">suggested{b.lunch?.during ? ' · while it incubates' : ''}</span>
                      </div>
                    )
                  }
                  const i = b.item
                  const v = live(i)
                  const id = `${i.protocol}-${i.stepKey}-${i.kind}`
                  const short = px(b.end - b.start) < 40
                  const colour = PROTOCOL_COLOURS[i.protocol % PROTOCOL_COLOURS.length]
                  const what = i.kind === 'step' ? `Step ${i.step}` : i.kind === 'timer' ? `Timer · step ${i.step}` : `Incubation · step ${i.step}`
                  const length = i.kind === 'step' && !v.minutes ? 'no time yet' : formatMinutes(v.minutes)
                  const canMove = !!edit && i.kind === 'step'
                  const title = i.kind === 'step' ? i.label : i.kind === 'timer' ? i.label : i.label || 'Incubation'
                  return (
                    <div
                      key={id}
                      className={`tl-block ${i.kind}${short ? ' short' : ''}${!i.known ? ' unknown' : ''}${b.clipped ? ' clipped' : ''}${canMove ? ' movable' : ''}${drag?.item === i ? ' active' : ''}`}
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
                      <span className="tl-time num">
                        {i.kind === 'timer' ? '⏱ ' : i.kind === 'wait' ? '◷ ' : ''}
                        {clock(v.start)}
                        {short ? '' : `–${clock(v.start + v.minutes)}`}
                      </span>
                      <span className="tl-title">{title}</span>
                      {!short && <span className="tl-sub">{i.kind === 'step' ? `Step ${i.step} · ${length}` : length}</span>}
                      {b.clipped && <span className="tl-more num">continues · {formatMinutes(v.minutes)} in all</span>}
                      {hover?.id === id &&
                        !drag &&
                        createPortal(
                        <span className="tl-tip" role="tooltip" style={{ left: hover.x, top: hover.y, transform: hover.flip ? 'translateX(-100%)' : undefined }}>
                          <span className="eyebrow">{what}</span>
                          <strong>{title}</strong>
                          <span className="num">
                            {clock(v.start)}–{clock(v.start + v.minutes)} · {length}
                          </span>
                          {i.kind === 'step' && i.shift ? <span className="muted">Moved {i.shift > 0 ? '+' : '−'}{formatMinutes(Math.abs(i.shift))} from its own start</span> : null}
                          {i.kind !== 'step' && <span className="muted">Not counted as hands-on time</span>}
                          {edit && <span className="muted">{i.kind === 'step' ? 'Drag to move, drag the bottom edge to change its length. Click to open.' : 'Drag the bottom edge to change its length.'}</span>}
                        </span>
                      , document.body)}
                      {edit && !b.clipped && (
                        <span className="tl-resize" aria-hidden="true" onPointerDown={(e) => begin(e, i, 'resize')} onPointerMove={track} onPointerUp={end} onPointerCancel={end} />
                      )}
                    </div>
                  )
                })}
              </div>
            )
          })}
        </div>
      </div>
      <div className="tl-legend" aria-hidden="true">
        <span className="tl-key step">Hands-on</span>
        <span className="tl-key timer">Timer</span>
        <span className="tl-key wait">Incubation</span>
        <span className="tl-key lunch">Lunch</span>
      </div>
    </div>
  )
}

/** A protocol on its own, starting on day one at 10:00 or whatever it says. */
export function ProtocolTimeline({ modules, name, edit }: { modules: Module[]; name: string; edit?: TimelineEdit }) {
  const timeline = useMemo(() => protocolTimeline({ name, modules }, 0), [modules, name])
  if (!timeline.items.length) return null
  return (
    <details className="tl-box" open>
      <summary className="eyebrow">Timeline</summary>
      <TimelineView timeline={timeline} edit={edit} />
    </details>
  )
}
