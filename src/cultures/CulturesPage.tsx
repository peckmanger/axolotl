import { useMemo, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import {
  alertText,
  daysIn,
  PROJECT_WITHIN_HOURS,
  growthCurve,
  growthPer48h,
  logOf,
  logRow,
  lineRow,
  newLine,
  newLog,
  projected,
  statusOf,
  toLine,
  toLog,
  type CultureLine,
  type CultureLog,
  type CultureStatus,
  type LogKind,
} from '../domain/cultures'
import { splitPlan } from '../domain/cultures'
import { useAction } from '../lib/useAction'
import { Empty, PageHead } from '../pages/Page'
import { useCanWrite, useRecords, useStorage } from '../storage/StorageProvider'
import { SidePanel, Tabs } from '../shell/SidePanel'
import { Chip, useProjects } from '../projects/ProjectsPages'
import { useOpenTab } from '../shell/tabs'
import { GrowthChart } from './GrowthChart'

// The culture tracker: the lines you are keeping, what each one needs today,
// and the log behind it. Everything that is due comes from
// domain/cultures.ts, which the push function shares, so the badge here and
// the morning notification always say the same thing.

const today = () => new Date().toISOString().slice(0, 10)
const pc = (x: number) => `${x >= 10 ? x.toFixed(1) : x.toFixed(2)} %`

export function useCultures() {
  const lineRecords = useRecords('culture_lines')
  const logRecords = useRecords('culture_log')
  const lines = useMemo(() => lineRecords.map((r) => toLine(r.data)).filter((l) => !l.deleted_at), [lineRecords])
  const logs = useMemo(() => logRecords.map((r) => toLog(r.data)).filter((l) => !l.deleted_at), [logRecords])
  return { lines, logs }
}

function Badges({ line, logs, day }: { line: CultureLine; logs: CultureLog[]; day: string }) {
  const due = statusOf(line, logs, day)
  if (!due.alerts.length) return <span className="tag ok">On schedule</span>
  return (
    <>
      {due.alerts.map((a) => (
        <span key={`${a.kind}-${a.day}`} className={`tag ${a.level === 'overdue' || a.level === 'expired' ? 'warn' : 'idle'}`}>
          {alertText(a)}
        </span>
      ))}
    </>
  )
}

// ------------------------------------------------------------------ the list

export function CulturesPage() {
  const { storage } = useStorage()
  const { canWrite, reason } = useCanWrite('culture_lines')
  const { lines, logs } = useCultures()
  const { busy, error, run } = useAction()
  const navigate = useNavigate()
  const [tab, setTab] = useState<CultureStatus>('active')
  const day = today()

  const shown = lines.filter((l) => l.status === tab).sort((a, b) => a.name.localeCompare(b.name))
  const needy = lines.filter((l) => l.status === 'active' && statusOf(l, logs, day).alerts.length > 0)

  const create = () =>
    run(async () => {
      const line = newLine('New line', day)
      await storage.save('culture_lines', lineRow(line))
      navigate(`/cultures/${line.id}`)
    })

  return (
    <>
      <PageHead
        crumb="Cultures"
        title="Cultures"
        actions={
          canWrite && (
            <button className="btn primary" disabled={busy} onClick={create}>
              New line
            </button>
          )
        }
      />
      <div className="page wide">
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        {!canWrite && <p className="hint">{reason}</p>}
        {needy.length > 0 && tab === 'active' && (
          <p className="notice">
            {needy.length === 1 ? 'One line needs' : `${needy.length} lines need`} attention today: {needy.map((l) => l.name).join(', ')}.
          </p>
        )}
        <Tabs
          tabs={[
            { id: 'active' as const, label: 'In culture', count: lines.filter((l) => l.status === 'active').length },
            { id: 'frozen' as const, label: 'Frozen down', count: lines.filter((l) => l.status === 'frozen').length },
            { id: 'ended' as const, label: 'Ended', count: lines.filter((l) => l.status === 'ended').length },
          ]}
          value={tab}
          onChange={setTab}
        />
        {shown.length === 0 ? (
          <Empty title="Nothing here yet">
            {tab === 'active' ? 'A line you start appears here with the days it has been in culture and what it needs next.' : 'Lines you freeze down or end are kept here with their log.'}
          </Empty>
        ) : (
          <div className="culture-grid">
            {shown.map((line) => {
              const mine = logOf(line.id, logs)
              const now = projected(mine, new Date())
              const days = daysIn(line, day)
              return (
                <Link key={line.id} to={`/cultures/${line.id}`} className="culture-card">
                  <div className="culture-card-head">
                    <strong>{line.name}</strong>
                    {days !== null && <span className="num culture-day">Day {days}</span>}
                  </div>
                  <div className="culture-now">{now ? pc(now.value) : '—'}</div>
                  <small>
                    {now ? (now.estimated ? `estimated, counted ${Math.round(now.hours)} h ago` : `counted ${now.hours < 3 ? 'just now' : `${Math.round(now.hours)} h ago`}`) : 'no count yet'}
                    {line.strain ? ` · ${line.strain}` : ''}
                  </small>
                  <div className="culture-tags">
                    <Badges line={line} logs={logs} day={day} />
                  </div>
                </Link>
              )
            })}
          </div>
        )}
      </div>
    </>
  )
}

// ------------------------------------------------------------------ one line

const LOG_LABELS: Record<LogKind, string> = { count: 'Count', split: 'Split', blood: 'Fresh blood', medium: 'Medium change', note: 'Note' }

export function CulturePage() {
  const { id } = useParams()
  const { storage } = useStorage()
  const { canWrite, reason } = useCanWrite('culture_lines')
  const { lines, logs } = useCultures()
  const { busy, error, run } = useAction()
  const openTab = useOpenTab()
  const [panel, setPanel] = useState<'details' | 'log' | null>(null)
  const [draft, setDraft] = useState<CultureLog | null>(null)
  const day = today()

  const line = lines.find((l) => l.id === id)
  if (!line)
    return (
      <>
        <PageHead crumb="Cultures" title="Not found" />
        <div className="page">
          <Empty title="No such line">
            <Link to="/cultures" className="linkbtn">
              All cultures
            </Link>
          </Empty>
        </div>
      </>
    )

  const mine = logOf(line.id, logs)
  const curve = growthCurve(mine)
  const rate = growthPer48h(curve)
  const now = projected(mine, new Date())
  const due = statusOf(line, logs, day)
  const days = daysIn(line, day)
  const change = (patch: Partial<CultureLine>) => run(() => storage.save('culture_lines', lineRow({ ...line, ...patch })))

  const plan =
    now && line.target_parasitaemia
      ? splitPlan({ parasitaemia: now.value, target: line.target_parasitaemia, volume: line.volume_ml ?? 10, haematocrit: line.haematocrit ?? 4 })
      : null

  const addLog = (kind: LogKind) => {
    const base = newLog(line.id, kind)
    if (kind === 'count') base.parasitaemia = now ? Number(now.value.toFixed(2)) : null
    if (kind === 'split' && plan && !('error' in plan)) {
      base.split_factor = Number(plan.factor.toFixed(2))
      base.carried_ml = Number(plan.carryMl.toFixed(2))
      base.total_ml = line.volume_ml
    }
    if (kind === 'blood') base.lot = line.blood_lot
    if (kind === 'medium') base.lot = line.medium_lot
    setDraft(base)
    setPanel('log')
  }

  const saveLog = () =>
    run(async () => {
      if (!draft) return
      await storage.save('culture_log', logRow(draft))
      setPanel(null)
      setDraft(null)
    })

  return (
    <>
      <PageHead
        crumb={`Cultures${line.strain ? ` · ${line.strain}` : ''}`}
        title={line.name}
        actions={
          canWrite && (
            <button className="btn" onClick={() => setPanel('details')}>
              Details
            </button>
          )
        }
      />
      <div className="page wide">
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        {!canWrite && <p className="hint">{reason}</p>}

        <div className="culture-head">
          <div className="culture-big">
            <span className="num big">{now ? pc(now.value) : '—'}</span>
            <small>
              {now
                ? now.estimated
                  ? `estimated from the count ${Math.round(now.hours)} h ago`
                  : `counted ${now.hours < 3 ? 'just now' : `${Math.round(now.hours)} h ago`}${now.hours > PROJECT_WITHIN_HOURS ? ', too long ago to carry forward' : ''}`
                : 'no count logged yet'}
            </small>
          </div>
          <dl className="kv">
            <dt>Day in culture</dt>
            <dd className="num">{days === null ? 'not thawed yet' : days}</dd>
            <dt>Growth</dt>
            <dd>{rate ? `${rate.toFixed(1)}× per 48 h` : 'needs two counts'}</dd>
            <dt>Blood due</dt>
            <dd>{due.bloodDue ?? 'not scheduled'}</dd>
            <dt>Medium due</dt>
            <dd>{due.mediumDue ?? 'not scheduled'}</dd>
          </dl>
        </div>
        <div className="culture-tags">
          <Badges line={line} logs={logs} day={day} />
        </div>

        {canWrite && (
          <div className="actions culture-actions">
            <button className="btn primary" disabled={busy} onClick={() => addLog('count')}>
              Log a count
            </button>
            <button className="btn" disabled={busy} onClick={() => addLog('split')}>
              Log a split
            </button>
            <button className="btn" disabled={busy} onClick={() => addLog('blood')}>
              Fresh blood
            </button>
            <button className="btn" disabled={busy} onClick={() => addLog('medium')}>
              Medium change
            </button>
            <button className="btn" disabled={busy} onClick={() => addLog('note')}>
              Note
            </button>
          </div>
        )}

        <section className="section" aria-labelledby="c-split">
          <h2 className="h2" id="c-split">
            Next split
          </h2>
          {plan && !('error' in plan) ? (
            <>
              <p className="calc-summary">
                Carry {plan.carryMl < 1 ? `${(plan.carryMl * 1000).toFixed(0)} µL` : `${plan.carryMl.toFixed(2)} mL`} into {plan.bloodMl.toFixed(2)} mL cells +{' '}
                {plan.mediumMl.toFixed(2)} mL medium
              </p>
              <p className="hint">
                1:{plan.factor.toFixed(1)} from {pc(now!.value)} to {pc(line.target_parasitaemia!)}, for {line.volume_ml ?? 10} mL at {line.haematocrit ?? 4} % haematocrit.
              </p>
              {plan.warnings.map((w) => (
                <p key={w} className="notice">
                  {w}
                </p>
              ))}
            </>
          ) : (
            <p className="hint">{plan && 'error' in plan ? plan.error : 'Log a count and set a target in Details to see the split worked out.'}</p>
          )}
          <div className="actions">
            <button
              className="btn"
              onClick={() =>
                openTab(
                  `/calc/culture_split?inputs=${encodeURIComponent(
                    JSON.stringify({ parasitaemia: String(now ? now.value.toFixed(2) : ''), target: String(line.target_parasitaemia ?? ''), volume: String(line.volume_ml ?? 10), haematocrit: String(line.haematocrit ?? 4) }),
                  )}`,
                  'Culture split',
                )
              }
            >
              Open the calculator
            </button>
          </div>
        </section>

        <section className="section" aria-labelledby="c-growth">
          <h2 className="h2" id="c-growth">
            Growth
          </h2>
          {curve.length < 2 ? <p className="hint">Two counts draw a curve.</p> : <GrowthChart points={curve} target={line.target_parasitaemia} />}
        </section>

        <section className="section" aria-labelledby="c-log">
          <h2 className="h2" id="c-log">
            Log
          </h2>
          {mine.length === 0 ? (
            <p className="hint">Nothing logged yet.</p>
          ) : (
            <div className="culture-log">
              {[...mine].reverse().map((e) => (
                <div className="row" key={e.id}>
                  <span className="num culture-log-when">{new Date(e.at).toLocaleString('en-GB', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })}</span>
                  <span className="culture-log-kind">{LOG_LABELS[e.kind]}</span>
                  <span className="grow">
                    {e.kind === 'count' && e.parasitaemia !== null ? pc(e.parasitaemia) : ''}
                    {e.kind === 'split' && e.split_factor ? `1:${e.split_factor}${e.carried_ml ? ` · carried ${e.carried_ml} mL` : ''}` : ''}
                    {(e.kind === 'blood' || e.kind === 'medium') && e.lot ? `lot ${e.lot}` : ''}
                    {e.stage ? ` · ${e.stage}` : ''}
                    {e.note ? ` ${e.note}` : ''}
                  </span>
                  {canWrite && (
                    <button
                      className="linkbtn"
                      disabled={busy}
                      onClick={() => {
                        setDraft(e)
                        setPanel('log')
                      }}
                    >
                      Edit
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      {panel === 'details' && (
        <SidePanel title={line.name} onClose={() => setPanel(null)}>
          <LineFields line={line} busy={busy} onChange={change} />
        </SidePanel>
      )}
      {panel === 'log' && draft && (
        <SidePanel
          title={LOG_LABELS[draft.kind]}
          onClose={() => {
            setPanel(null)
            setDraft(null)
          }}
        >
          <LogFields draft={draft} onChange={setDraft} />
          <div className="actions">
            <button className="btn primary" disabled={busy} onClick={saveLog}>
              Save
            </button>
            {!draft.deleted_at && mine.some((e) => e.id === draft.id) && (
              <button
                className="btn"
                disabled={busy}
                onClick={() =>
                  run(async () => {
                    await storage.save('culture_log', logRow({ ...draft, deleted_at: new Date().toISOString() }))
                    setPanel(null)
                    setDraft(null)
                  })
                }
              >
                Delete entry
              </button>
            )}
          </div>
        </SidePanel>
      )}
    </>
  )
}

/** A field id from its label, so every input here has a label of its own. */
const fieldId = (label: string) => `cf-${label.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`

function Num({ label, value, onChange, unit, step }: { label: string; value: number | null; onChange: (v: number | null) => void; unit?: string; step?: string }) {
  const id = fieldId(label)
  return (
    <div className="field">
      <label htmlFor={id}>
        {label}
        {unit ? ` (${unit})` : ''}
      </label>
      <input
        id={id}
        className="input"
        type="number"
        step={step ?? 'any'}
        value={value ?? ''}
        onChange={(e) => onChange(e.target.value === '' ? null : Number(e.target.value))}
      />
    </div>
  )
}

function Text({ label, value, onChange, type = 'text' }: { label: string; value: string | null; onChange: (v: string | null) => void; type?: string }) {
  const id = fieldId(label)
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <input id={id} className="input" type={type} value={value ?? ''} onChange={(e) => onChange(e.target.value || null)} />
    </div>
  )
}

function LineFields({ line, busy, onChange }: { line: CultureLine; busy: boolean; onChange: (patch: Partial<CultureLine>) => void }) {
  const projects = useProjects().live
  const [name, setName] = useState(line.name)
  return (
    <div className="stack">
      <div className="field">
        <label htmlFor="c-name">Name</label>
        <input id="c-name" className="input" value={name} disabled={busy} onChange={(e) => setName(e.target.value)} onBlur={() => name.trim() && name !== line.name && onChange({ name: name.trim() })} />
      </div>
      <div className="row-fields">
        <Text label="Strain" value={line.strain} onChange={(strain) => onChange({ strain })} />
        <Text label="Organism" value={line.organism} onChange={(organism) => onChange({ organism })} />
      </div>
      <div className="row-fields">
        <Text label="Thawed on" type="date" value={line.thawed_on} onChange={(thawed_on) => onChange({ thawed_on })} />
        <Text label="Source" value={line.source} onChange={(source) => onChange({ source })} />
      </div>
      <div className="field">
        <label htmlFor="c-project">Project</label>
        <select id="c-project" className="input" value={line.project_id ?? ''} onChange={(e) => onChange({ project_id: e.target.value || null })}>
          <option value="">No project</option>
          {projects.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
        {line.project_id && <Chip colour={projects.find((p) => p.id === line.project_id)?.colour ?? '#0b0b0b'} label={projects.find((p) => p.id === line.project_id)?.name} />}
      </div>
      <div className="row-fields">
        <Num label="Blood every" unit="days" value={line.blood_every_days} onChange={(blood_every_days) => onChange({ blood_every_days })} />
        <Num label="Medium every" unit="days" value={line.medium_every_days} onChange={(medium_every_days) => onChange({ medium_every_days })} />
      </div>
      <div className="row-fields">
        <Text label="Blood lot" value={line.blood_lot} onChange={(blood_lot) => onChange({ blood_lot })} />
        <Text label="Blood expires" type="date" value={line.blood_expires_on} onChange={(blood_expires_on) => onChange({ blood_expires_on })} />
      </div>
      <div className="row-fields">
        <Text label="Medium lot" value={line.medium_lot} onChange={(medium_lot) => onChange({ medium_lot })} />
        <Text label="Medium expires" type="date" value={line.medium_expires_on} onChange={(medium_expires_on) => onChange({ medium_expires_on })} />
      </div>
      <div className="row-fields">
        <Num label="Volume" unit="mL" value={line.volume_ml} onChange={(volume_ml) => onChange({ volume_ml })} />
        <Num label="Haematocrit" unit="%" value={line.haematocrit} onChange={(haematocrit) => onChange({ haematocrit })} />
        <Num label="Target count" unit="%" value={line.target_parasitaemia} onChange={(target_parasitaemia) => onChange({ target_parasitaemia })} />
      </div>
      <div className="field">
        <label id="c-status">Status</label>
        <div className="choices" role="group" aria-labelledby="c-status">
          {(['active', 'frozen', 'ended'] as CultureStatus[]).map((s) => (
            <button
              key={s}
              type="button"
              aria-pressed={line.status === s}
              disabled={busy}
              onClick={() => onChange({ status: s, ended_on: s === 'active' ? null : (line.ended_on ?? today()) })}
            >
              {s === 'active' ? 'In culture' : s === 'frozen' ? 'Frozen down' : 'Ended'}
            </button>
          ))}
        </div>
        <p className="hint">A line that is not in culture is not counted as due and sends no reminders. Its log is kept.</p>
      </div>
      <div className="field">
        <label htmlFor="c-notes">Notes</label>
        <textarea id="c-notes" className="input" rows={4} defaultValue={line.notes ?? ''} onBlur={(e) => onChange({ notes: e.target.value || null })} />
      </div>
    </div>
  )
}

function LogFields({ draft, onChange }: { draft: CultureLog; onChange: (d: CultureLog) => void }) {
  const set = (patch: Partial<CultureLog>) => onChange({ ...draft, ...patch })
  return (
    <div className="stack">
      <div className="field">
        <label htmlFor="l-at">When</label>
        <input id="l-at" className="input" type="datetime-local" value={draft.at.slice(0, 16)} onChange={(e) => e.target.value && set({ at: new Date(e.target.value).toISOString() })} />
      </div>
      {draft.kind === 'count' && (
        <div className="row-fields">
          <Num label="Count" unit="%" value={draft.parasitaemia} onChange={(parasitaemia) => set({ parasitaemia })} />
          <Text label="Stage" value={draft.stage} onChange={(stage) => set({ stage })} />
        </div>
      )}
      {draft.kind === 'split' && (
        <div className="row-fields">
          <Num label="Diluted" unit="fold" value={draft.split_factor} onChange={(split_factor) => set({ split_factor })} />
          <Num label="Carried over" unit="mL" value={draft.carried_ml} onChange={(carried_ml) => set({ carried_ml })} />
          <Num label="New volume" unit="mL" value={draft.total_ml} onChange={(total_ml) => set({ total_ml })} />
        </div>
      )}
      {(draft.kind === 'blood' || draft.kind === 'medium') && <Text label="Lot" value={draft.lot} onChange={(lot) => set({ lot })} />}
      <div className="field">
        <label htmlFor="l-note">Note</label>
        <textarea id="l-note" className="input" rows={3} value={draft.note ?? ''} onChange={(e) => set({ note: e.target.value || null })} />
      </div>
      {draft.kind === 'split' && <p className="hint">A split counts as fresh blood and medium, so both schedules start again from here.</p>}
    </div>
  )
}
