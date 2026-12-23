import {
  INSTRUMENT_TYPES,
  SERVICE_WORDS,
  instrumentDetail,
  instrumentTypeLabel,
  serviceState,
  type Instrument,
  type InstrumentType,
} from '../domain/instrumentRecords'
import type { InstrumentModule } from '../domain/modules'
import { useOpenTab } from '../shell/tabs'
import { useInstruments } from './InstrumentsPage'

// An instrument in a step (V2.20.0): which machine, and what to set on it.
// The step shows the make, model and serial, so a write-up names the machine
// rather than "the microscope", and says if it is out of action or overdue a
// service before you walk over to it.

export function InstrumentEditor({ m, onChange }: { m: InstrumentModule; onChange: (m: InstrumentModule) => void }) {
  const list = useInstruments()
  const openTab = useOpenTab()
  const set = (patch: Partial<InstrumentModule>) => onChange({ ...m, ...patch })
  const want = m.want ?? []
  const offered = want.length ? list.filter((i) => want.includes(i.type)) : list

  return (
    <div className="stack-s">
      <div className="field">
        <label htmlFor={`${m.id}-inst`}>Instrument</label>
        <select id={`${m.id}-inst`} className="input sm" value={m.instrumentId ?? ''} onChange={(e) => set({ instrumentId: e.target.value || undefined })}>
          <option value="">Nothing chosen</option>
          {offered.map((i) => (
            <option key={i.id} value={i.id}>
              {i.name}
              {i.out_of_action ? ' (out of action)' : ''}
            </option>
          ))}
        </select>
        {!list.length ? (
          <p className="hint">
            No instruments yet.{' '}
            <button className="linkbtn" type="button" onClick={() => openTab('/settings/instruments', 'Settings')}>
              Add one
            </button>{' '}
            and it will be offered here.
          </p>
        ) : (
          <p className="hint">From your instrument list, so the run records which machine it was.</p>
        )}
      </div>
      <div className="field">
        <label htmlFor={`${m.id}-kind`}>Only offer</label>
        <select
          id={`${m.id}-kind`}
          className="input sm"
          value={want[0] ?? ''}
          onChange={(e) => set({ want: e.target.value ? [e.target.value as InstrumentType] : undefined })}
        >
          <option value="">Any kind</option>
          {INSTRUMENT_TYPES.map((t) => (
            <option key={t.id} value={t.id}>
              {t.label}
            </option>
          ))}
        </select>
      </div>
      <div className="field">
        <label htmlFor={`${m.id}-settings`}>Settings for this step</label>
        <input
          id={`${m.id}-settings`}
          className="input sm"
          value={m.settings ?? ''}
          onChange={(e) => set({ settings: e.target.value || undefined })}
          placeholder="63× oil, GFP 200 ms"
        />
      </div>
      <div className="field">
        <label htmlFor={`${m.id}-note`}>Note (optional)</label>
        <input id={`${m.id}-note`} className="input sm" value={m.note ?? ''} onChange={(e) => set({ note: e.target.value || undefined })} />
      </div>
      <InstrumentView m={m} />
    </div>
  )
}

export function InstrumentView({ m }: { m: InstrumentModule }) {
  const list = useInstruments()
  const chosen = m.instrumentId ? list.find((i) => i.id === m.instrumentId) : undefined
  if (!chosen)
    return (
      <div className="reagent-view">
        <span className="strong">No instrument chosen</span>
        {m.settings && <span className="num">{m.settings}</span>}
        {m.note && <span className="muted">{m.note}</span>}
      </div>
    )
  return <InstrumentCard instrument={chosen} settings={m.settings} note={m.note} />
}

/** One machine, as a step shows it. Also used by the incubation and imaging steps. */
export function InstrumentCard({ instrument, settings, note }: { instrument: Instrument; settings?: string; note?: string }) {
  const state = serviceState(instrument)
  return (
    <div className="instrument-card">
      <div className="instrument-head">
        <span className="strong">{instrument.name}</span>
        <span className="muted">{instrumentTypeLabel(instrument.type)}</span>
        {instrument.out_of_action && <span className="tag warn">Out of action</span>}
        {state !== 'ok' && state !== 'unknown' && <span className={`tag service-${state}`}>{SERVICE_WORDS[state]}</span>}
      </div>
      {instrumentDetail(instrument) && <div className="muted">{instrumentDetail(instrument)}</div>}
      {instrument.location && <div className="muted">{instrument.location}</div>}
      {settings && <div className="num">{settings}</div>}
      {note && <div className="muted">{note}</div>}
    </div>
  )
}
