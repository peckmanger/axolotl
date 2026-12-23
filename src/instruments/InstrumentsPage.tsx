import { LabShare, useLabMark } from '../lab/LabShare'
import { useMemo, useState } from 'react'
import {
  INSTRUMENT_TYPES,
  SERVICE_WORDS,
  instrumentDetail,
  instrumentRow,
  instrumentTypeLabel,
  newInstrument,
  serviceState,
  sortInstruments,
  toInstrument,
  type Instrument,
  type InstrumentSort,
  type InstrumentType,
} from '../domain/instrumentRecords'
import { useAction } from '../lib/useAction'
import { Empty } from '../pages/Page'
import { SidePanel } from '../shell/SidePanel'
import { useCanWrite, useOptionalRecords, useStorage } from '../storage/StorageProvider'

// The machines in the lab (V2.20.0): a list you can scan, and a panel on the
// right for the details, the way a database entry is edited everywhere else
// in the app. It was a place of its own until V2.31.0; Paul moved it to
// Settings, since machines are set up once and then only pointed at.

/** Every instrument, retired ones left out. */
export function useInstruments(): Instrument[] {
  const records = useOptionalRecords('instruments', { lab: true })
  return useMemo(() => records.map((r) => toInstrument(r.data)).filter((i) => !i.deleted_at), [records])
}

const SORTS: { id: InstrumentSort; label: string }[] = [
  { id: 'name', label: 'Name' },
  { id: 'type', label: 'Kind' },
  { id: 'service', label: 'Service' },
  { id: 'location', label: 'Where' },
]

/** "Overdue · 10 Dec 2026", so the tag says what the date means. */
const niceDate = (day: string) => new Date(`${day}T12:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })
function serviceLabel(i: Instrument): string {
  const state = serviceState(i)
  if (!i.service_due) return SERVICE_WORDS[state]
  if (state === 'overdue') return `Overdue · ${niceDate(i.service_due)}`
  if (state === 'soon') return `Due soon · ${niceDate(i.service_due)}`
  return `Due ${niceDate(i.service_due)}`
}

export function InstrumentsSettings() {
  const { storage } = useStorage()
  const { canWrite, reason } = useCanWrite('instruments')
  const list = useInstruments()
  const mark = useLabMark('instruments')
  const { busy, error, run } = useAction()
  const [chosen, setChosen] = useState<Instrument | null>(null)
  const [q, setQ] = useState('')
  const [sort, setSort] = useState<InstrumentSort>('name')
  const [kind, setKind] = useState<'all' | InstrumentType>('all')

  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase()
    return sortInstruments(
      list.filter(
        (i) =>
          (kind === 'all' || i.type === kind) &&
          (!needle || `${i.name} ${instrumentDetail(i)} ${i.location ?? ''} ${i.notes ?? ''}`.toLowerCase().includes(needle)),
      ),
      sort,
    )
  }, [list, q, sort, kind])

  const save = (i: Instrument) => run(async () => void (await storage.save('instruments', instrumentRow(i))))
  const retire = (i: Instrument) =>
    run(async () => {
      await storage.save('instruments', instrumentRow({ ...i, deleted_at: new Date().toISOString() }))
      setChosen(null)
    })

  return (
    <>
      <section className="section" aria-labelledby="s-instruments">
        <h2 className="h2" id="s-instruments">
          Instruments
        </h2>
        <p className="hint">The machines in the lab, for a protocol step to point at. A machine you set up here is offered wherever a step asks for one.</p>
        {canWrite && (
          <div className="actions" style={{ paddingBottom: 14 }}>
            <button className="btn primary" onClick={() => setChosen(newInstrument())}>
              New instrument
            </button>
          </div>
        )}
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        {!canWrite && <p className="hint">{reason}</p>}
        {list.length > 0 && (
          <div className="filters">
            <input className="input sm" placeholder="Search instruments" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search instruments" />
            <label className="field inline">
              <span>Kind</span>
              <select className="input sm" value={kind} onChange={(e) => setKind(e.target.value as 'all' | InstrumentType)}>
                <option value="all">All</option>
                {INSTRUMENT_TYPES.filter((t) => list.some((i) => i.type === t.id)).map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="field inline">
              <span>Sort</span>
              <select className="input sm" value={sort} onChange={(e) => setSort(e.target.value as InstrumentSort)}>
                {SORTS.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.label}
                  </option>
                ))}
              </select>
            </label>
          </div>
        )}
        {!list.length ? (
          <Empty title="No instruments yet">
            Add the machines you use and a protocol step can point at one, so a run records which incubator, scope or thermocycler it actually was — and the
            service dates live somewhere other than a sticker.
          </Empty>
        ) : !shown.length ? (
          <p className="muted">Nothing matches that.</p>
        ) : (
          <div className="table-wrap">
            <table className="tbl rows">
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Kind</th>
                  <th>Make and model</th>
                  <th>Where</th>
                  <th>Service</th>
                </tr>
              </thead>
              <tbody>
                {shown.map((i) => {
                  const state = serviceState(i)
                  return (
                    <tr key={i.id} className={i.out_of_action ? 'dim' : undefined}>
                      <td>
                        <button className="linkbtn strong" onClick={() => setChosen(i)}>
                          {i.name || 'Unnamed'}
                        </button>
                        {mark(i.id)}
                        {i.out_of_action && <span className="tag warn">Out of action</span>}
                      </td>
                      <td>{instrumentTypeLabel(i.type)}</td>
                      <td className="muted">{instrumentDetail(i) || '—'}</td>
                      <td className="muted">{i.location ?? '—'}</td>
                      <td>
                        <span className={`tag service-${state}`}>{serviceLabel(i)}</span>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
      {chosen && (
        <SidePanel title={list.some((i) => i.id === chosen.id) ? chosen.name || 'Instrument' : 'New instrument'} onClose={() => setChosen(null)}>
          <LabShare kind="instruments" id={chosen.id} />
          <InstrumentForm
            instrument={chosen}
            busy={busy}
            canWrite={canWrite}
            onSave={async (i) => {
              await save(i)
              setChosen(null)
            }}
            onRetire={list.some((i) => i.id === chosen.id) ? () => retire(chosen) : undefined}
          />
        </SidePanel>
      )}
    </>
  )
}

/** The details of one machine. Fields report on blur, so a save in flight never eats a keystroke. */
function InstrumentForm({
  instrument,
  busy,
  canWrite,
  onSave,
  onRetire,
}: {
  instrument: Instrument
  busy: boolean
  canWrite: boolean
  onSave: (i: Instrument) => void | Promise<void>
  onRetire?: () => void
}) {
  const [draft, setDraft] = useState(instrument)
  const set = (patch: Partial<Instrument>) => setDraft((d) => ({ ...d, ...patch }))
  const text = (key: 'manufacturer' | 'model' | 'serial' | 'location' | 'notes', label: string, hint?: string) => (
    <div className="field">
      <label htmlFor={`inst-${key}`}>{label}</label>
      <input id={`inst-${key}`} className="input sm" value={draft[key] ?? ''} onChange={(e) => set({ [key]: e.target.value || null } as Partial<Instrument>)} />
      {hint && <p className="hint">{hint}</p>}
    </div>
  )
  return (
    <form
      className="stack"
      onSubmit={(e) => {
        e.preventDefault()
        void onSave({ ...draft, name: draft.name.trim() })
      }}
    >
      <div className="field">
        <label htmlFor="inst-name">Name</label>
        <input
          id="inst-name"
          className="input"
          value={draft.name}
          onChange={(e) => set({ name: e.target.value })}
          placeholder="37 °C CO₂, room 4.12"
          required
        />
        <p className="hint">Whatever the lab calls it, so you recognise it in a step.</p>
      </div>
      <div className="field">
        <label htmlFor="inst-type">Kind</label>
        <select id="inst-type" className="input sm" value={draft.type} onChange={(e) => set({ type: e.target.value as InstrumentType })}>
          {INSTRUMENT_TYPES.map((t) => (
            <option key={t.id} value={t.id}>
              {t.label}
            </option>
          ))}
        </select>
        <p className="hint">Decides which steps offer it: an incubator shows up in an incubation, a scope in an imaging step.</p>
      </div>
      {text('manufacturer', 'Manufacturer')}
      {text('model', 'Model')}
      {text('serial', 'Serial number')}
      {text('location', 'Where it stands')}
      <div className="grid-two">
        <div className="field">
          <label htmlFor="inst-serviced">Last serviced</label>
          <input id="inst-serviced" className="input sm" type="date" value={draft.serviced_on ?? ''} onChange={(e) => set({ serviced_on: e.target.value || null })} />
        </div>
        <div className="field">
          <label htmlFor="inst-due">Next service due</label>
          <input id="inst-due" className="input sm" type="date" value={draft.service_due ?? ''} onChange={(e) => set({ service_due: e.target.value || null })} />
        </div>
      </div>
      <label className="check">
        <input type="checkbox" checked={draft.out_of_action} onChange={(e) => set({ out_of_action: e.target.checked })} />
        Out of action
      </label>
      <div className="field">
        <label htmlFor="inst-notes">Notes</label>
        <textarea id="inst-notes" className="input" rows={3} value={draft.notes ?? ''} onChange={(e) => set({ notes: e.target.value || null })} />
      </div>
      <div className="actions">
        <button className="btn primary" type="submit" disabled={!canWrite || !draft.name.trim()}>
          {busy ? 'Saving…' : 'Save'}
        </button>
        {onRetire && (
          <button className="btn" type="button" onClick={onRetire} disabled={!canWrite}>
            Retire
          </button>
        )}
      </div>
      {onRetire && <p className="hint">Retiring keeps the record, so an old protocol still says which machine it was.</p>}
    </form>
  )
}
