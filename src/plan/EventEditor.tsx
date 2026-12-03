import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { DAY_LABELS, dateOf, describeRule, EVENT_KINDS, formatRule, kindInfo, parseRule, type CalendarEvent, type EventKind, type Freq } from '../domain/calendar'
import { showCode } from '../domain/codes'
import { formatMinutes, parseMinutes } from '../domain/schedule'
import { SidePanel } from '../shell/SidePanel'

// One calendar entry, in the side panel on the Mac and as a sheet on the
// phone. Grouped the way you think about an entry: what it is, when it is,
// whether it repeats, and anything else.

const LENGTHS = [15, 30, 60, 90, 120, 180, 240]

export function EventEditor({
  e,
  projects,
  busy,
  onSave,
  onDelete,
  onRestore,
  onClose,
}: {
  e: CalendarEvent
  projects: { id: string; colour: string; code: string; name: string }[]
  busy: boolean
  onSave: (e: CalendarEvent) => void
  onDelete: (e: CalendarEvent) => void
  onRestore: (e: CalendarEvent, day: string) => void
  onClose: () => void
}) {
  const [d, setD] = useState(e)
  const [lengthText, setLengthText] = useState(e.minutes ? formatMinutes(e.minutes) : '')
  const repeats = d.rrule !== null
  const rule = useMemo(() => ({ freq: 'WEEKLY' as Freq, interval: 1, byday: [] as number[], count: null as number | null, until: null as string | null }), [])
  const current = d.rrule ? { ...rule, ...(parseRule(d.rrule) ?? {}) } : rule
  const setRule = (patch: Partial<typeof rule>) => setD({ ...d, rrule: formatRule({ ...current, ...patch }) })
  const allDay = d.time === null
  const colour = projects.find((p) => p.id === d.project_id)?.colour ?? kindInfo(d.kind).colour
  const badLength = lengthText.trim() !== '' && parseMinutes(lengthText) === null

  return (
    <SidePanel title={e.title ? 'Edit entry' : 'New entry'} onClose={onClose}>
      <div className="ev-form" style={{ ['--k' as string]: colour }}>
        <input
          id="ev-title"
          className="ev-title"
          aria-label="What"
          autoFocus
          value={d.title}
          placeholder="Split cultures"
          onChange={(x) => setD({ ...d, title: x.target.value })}
        />
        <div className="ev-kinds" role="radiogroup" aria-label="Kind">
          {EVENT_KINDS.map((k) => (
            <button key={k.id} type="button" role="radio" aria-checked={d.kind === k.id} style={{ ['--k' as string]: k.colour }} onClick={() => setD({ ...d, kind: k.id as EventKind })}>
              {k.label}
            </button>
          ))}
        </div>

        <fieldset className="ev-group">
          <legend>When</legend>
          <div className="field">
            <label htmlFor="ev-day">Day</label>
            <input id="ev-day" className="input" type="date" value={d.day} onChange={(x) => setD({ ...d, day: x.target.value || d.day })} />
            <p className="hint">{dateOf(d.day).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })}</p>
          </div>
          <label className="checkline">
            <input type="checkbox" checked={allDay} onChange={(x) => setD({ ...d, time: x.target.checked ? null : '10:00' })} /> All day
          </label>
          {!allDay && (
            <div className="grid2">
              <div className="field">
                <label htmlFor="ev-time">Starts</label>
                <input id="ev-time" className="input num" type="time" value={d.time ?? ''} onChange={(x) => setD({ ...d, time: x.target.value || d.time })} />
              </div>
              <div className="field">
                <label htmlFor="ev-length">Length</label>
                <input
                  id="ev-length"
                  className={`input num${badLength ? ' bad' : ''}`}
                  list="ev-lengths"
                  placeholder="1 h"
                  value={lengthText}
                  onChange={(x) => {
                    setLengthText(x.target.value)
                    const v = parseMinutes(x.target.value)
                    setD({ ...d, minutes: x.target.value.trim() === '' ? null : v ?? d.minutes })
                  }}
                />
                <datalist id="ev-lengths">
                  {LENGTHS.map((m) => (
                    <option key={m} value={formatMinutes(m)} />
                  ))}
                </datalist>
              </div>
            </div>
          )}
        </fieldset>

        <fieldset className="ev-group">
          <legend>Repeats</legend>
          <label className="checkline">
            <input type="checkbox" aria-label="Repeats" checked={repeats} onChange={(x) => setD({ ...d, rrule: x.target.checked ? 'FREQ=WEEKLY' : null })} /> {repeats ? describeRule(d.rrule) : 'Once'}
          </label>
          {repeats && (
            <>
              <div className="grid2">
                <div className="field">
                  <label htmlFor="ev-interval">Every</label>
                  <input
                    id="ev-interval"
                    className="input num"
                    inputMode="numeric"
                    value={String(current.interval)}
                    onChange={(x) => setRule({ interval: Math.max(1, Number(x.target.value) || 1) })}
                  />
                </div>
                <div className="field">
                  <label htmlFor="ev-freq">Unit</label>
                  <select id="ev-freq" className="input" value={current.freq} onChange={(x) => setRule({ freq: x.target.value as Freq })}>
                    <option value="DAILY">{current.interval === 1 ? 'Day' : 'Days'}</option>
                    <option value="WEEKLY">{current.interval === 1 ? 'Week' : 'Weeks'}</option>
                    <option value="MONTHLY">{current.interval === 1 ? 'Month' : 'Months'}</option>
                  </select>
                </div>
              </div>
              {current.freq === 'WEEKLY' && (
                <div className="field">
                  <label id="l-byday">On</label>
                  <div className="seg days" role="group" aria-labelledby="l-byday">
                    {DAY_LABELS.map((lbl, i) => (
                      <button
                        key={lbl}
                        type="button"
                        aria-pressed={current.byday.includes(i)}
                        onClick={() => setRule({ byday: current.byday.includes(i) ? current.byday.filter((x) => x !== i) : [...current.byday, i].sort() })}
                      >
                        {lbl}
                      </button>
                    ))}
                  </div>
                  <p className="hint">Nothing picked means the day above.</p>
                </div>
              )}
              <div className="field">
                <label htmlFor="ev-until">Until</label>
                <input id="ev-until" className="input" type="date" value={current.until ?? ''} onChange={(x) => setRule({ until: x.target.value || null, count: null })} />
                <p className="hint">Empty means it keeps going.</p>
              </div>
              {d.exdates.length > 0 && (
                <div className="field">
                  <label>Skipped</label>
                  {d.exdates.map((x) => (
                    <div className="row" key={x}>
                      <span className="grow num">{x}</span>
                      <button className="btn sm" onClick={() => onRestore(d, x)}>
                        Put back
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </>
          )}
        </fieldset>

        <fieldset className="ev-group">
          <legend>Details</legend>
          <div className="field">
            <label htmlFor="ev-project">Project</label>
            <select id="ev-project" className="input" value={d.project_id ?? ''} onChange={(x) => setD({ ...d, project_id: x.target.value || null })}>
              <option value="">No project</option>
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {showCode(p.code)} · {p.name}
                </option>
              ))}
            </select>
            <p className="hint">A project lends the entry its colour.</p>
          </div>
          <div className="field">
            <label htmlFor="ev-notes">Notes</label>
            <textarea id="ev-notes" className="input" rows={3} value={d.notes ?? ''} onChange={(x) => setD({ ...d, notes: x.target.value || null })} />
          </div>
          {d.experiment_ref && (
            <p className="hint">
              Planned from an <Link to={`/experiments/${d.experiment_ref}`}>experiment</Link>. Re-planning it replaces this entry.
            </p>
          )}
        </fieldset>

        <div className="ev-actions">
          <button className="btn primary" disabled={busy || !d.title.trim() || badLength} onClick={() => onSave(d)}>
            Save
          </button>
          <button className="btn" onClick={onClose}>
            Cancel
          </button>
          {e.title && (
            <button className="btn danger" disabled={busy} onClick={() => onDelete(d)} style={{ marginLeft: 'auto' }}>
              Delete
            </button>
          )}
        </div>
      </div>
    </SidePanel>
  )
}
