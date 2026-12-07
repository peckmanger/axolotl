import { useEffect, useState } from 'react'
import type { WorkingHours } from '../domain/workingHours'
import { DEFAULT_WORKING_HOURS } from '../domain/workingHours'
import { cleanWorkingHours, describeWorkingHours, hhmmMinutes } from '../domain/workTime'
import { useAction } from '../lib/useAction'
import { saveWorkingHours, useWorkingHours } from '../lib/workingHoursStore'
import { useCanWrite, useStorage } from '../storage/StorageProvider'

// Settings → Working hours: when you are in the lab. Synced, so the phone and
// the computer plan with the same hours.

const DAYS: { d: number; label: string }[] = [
  { d: 1, label: 'Mon' },
  { d: 2, label: 'Tue' },
  { d: 3, label: 'Wed' },
  { d: 4, label: 'Thu' },
  { d: 5, label: 'Fri' },
  { d: 6, label: 'Sat' },
  { d: 0, label: 'Sun' },
]

export function WorkingHoursSettings() {
  const { storage } = useStorage()
  const { canWrite, reason } = useCanWrite('user_settings')
  const saved = useWorkingHours()
  const [draft, setDraft] = useState<WorkingHours>(saved)
  const { busy, error, run } = useAction()
  const savedKey = JSON.stringify(saved)
  // Follow a change that arrives from the other device.
  useEffect(() => setDraft(saved), [savedKey]) // eslint-disable-line react-hooks/exhaustive-deps

  const s = hhmmMinutes(draft.start)
  const e = hhmmMinutes(draft.end)
  const problem = s === null || e === null ? 'Enter a start and an end time.' : e <= s ? 'The day has to end after it starts.' : !draft.days.length ? 'Pick at least one working day.' : null
  const changed = JSON.stringify(cleanWorkingHours(draft)) !== savedKey
  const toggleDay = (d: number) => setDraft((x) => ({ ...x, days: x.days.includes(d) ? x.days.filter((y) => y !== d) : [...x.days, d].sort() }))

  return (
    <section className="section" aria-labelledby="s-hours">
      <h2 className="h2" id="s-hours">
        Working hours
      </h2>
      <p className="hint">
        When you are in the lab. Experiments start at the beginning of the day and a protocol that would start after the end waits for the next morning; to-dos the planner makes, and culture care, land on working days. Synced to all your devices.
      </p>
      <div className="field">
        <label id="l-workdays">Working days</label>
        <div className="choices" role="group" aria-labelledby="l-workdays">
          {DAYS.map((x) => (
            <button key={x.d} type="button" aria-pressed={draft.days.includes(x.d)} disabled={!canWrite} onClick={() => toggleDay(x.d)}>
              {x.label}
            </button>
          ))}
        </div>
      </div>
      <div className="grid3">
        <div className="field">
          <label htmlFor="wh-start">Day starts</label>
          <input id="wh-start" className="input num" type="time" step={900} value={draft.start} disabled={!canWrite} onChange={(x) => setDraft({ ...draft, start: x.target.value })} />
        </div>
        <div className="field">
          <label htmlFor="wh-end">Day ends</label>
          <input id="wh-end" className="input num" type="time" step={900} value={draft.end} disabled={!canWrite} onChange={(x) => setDraft({ ...draft, end: x.target.value })} />
        </div>
      </div>
      {problem && <p className="error">{problem}</p>}
      {error && <p className="error" role="alert">{error}</p>}
      {!canWrite && reason && <p className="hint">{reason}</p>}
      {canWrite && (
        <div className="actions">
          <button className="btn primary" disabled={busy || !!problem || !changed} onClick={() => void run(() => saveWorkingHours(storage, draft))}>
            Save working hours
          </button>
          <button className="btn" disabled={busy} onClick={() => setDraft(DEFAULT_WORKING_HOURS)}>
            Reset to {describeWorkingHours(DEFAULT_WORKING_HOURS)}
          </button>
        </div>
      )}
      <p className="hint">Now: {describeWorkingHours(saved)}.</p>
    </section>
  )
}
