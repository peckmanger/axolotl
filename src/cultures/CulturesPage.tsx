import { LabShare, useLabMark } from '../lab/LabShare'
import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { addDays, today as localToday } from '../domain/calendar'
import { carePlan, CARE_DAYS, CARE_LABELS, splitDeadline, splitReminderAt, weekendPlan, WEEKEND_SPLIT } from '../domain/cultureCare'
import { useWorkingHours } from '../lib/workingHoursStore'
import { showCode } from '../domain/projects'
import {
  alertText,
  daysIn,
  PROJECT_WITHIN_HOURS,
  growthCurve,
  growthTrack,
  growthPer48h,
  logOf,
  logRow,
  lineRow,
  newLine,
  newLog,
  projected,
  statusOf,
  type CultureLine,
  type CultureLog,
  type CultureStatus,
  type LogKind,
} from '../domain/cultures'
import { splitPlan } from '../domain/cultures'
import { useAction } from '../lib/useAction'
import { Empty, PageHead } from '../pages/Page'
import { lineFor, predictStage, stageText, type ParasiteLine } from '../domain/parasiteStages'
import { useParasiteLines } from '../lib/parasiteStore'
import { useCanWrite, useStorage } from '../storage/StorageProvider'
import { SidePanel, Tabs } from '../shell/SidePanel'
import { Chip, useExperiments, useProjects } from '../projects/ProjectsPages'
import { useOpenTab } from '../shell/tabs'
import { CareRow } from './CareList'
import { GrowthChart } from './GrowthChart'
import { useCultures } from './useCultures'

// The culture tracker: the lines you are keeping, what each one needs today,
// and the log behind it. Everything that is due comes from
// domain/cultures.ts, which the push function shares, so the badge here and
// the morning notification always say the same thing.

// The local day, as the calendar counts it: a count at 00:30 belongs to today.
const today = () => localToday()
const pc = (x: number) => `${x >= 10 ? x.toFixed(1) : x.toFixed(2)} %`

export { useCultures }

function Badges({ line, logs, day }: { line: CultureLine; logs: CultureLog[]; day: string }) {
  const due = statusOf(line, logs, day, useWorkingHours().days)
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
  const { lines, logs } = useCultures(true)
  const mark = useLabMark('culture_lines')
  const { busy, error, run } = useAction()
  const navigate = useNavigate()
  const [tab, setTab] = useState<CultureStatus>('active')
  const day = today()
  const workDays = useWorkingHours().days

  const shown = lines.filter((l) => l.status === tab).sort((a, b) => a.name.localeCompare(b.name))
  const needy = lines.filter((l) => l.status === 'active' && statusOf(l, logs, day, workDays).alerts.length > 0)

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
            { id: 'ended' as const, label: 'Discarded', count: lines.filter((l) => l.status === 'ended').length },
          ]}
          value={tab}
          onChange={setTab}
        />
        {shown.length === 0 ? (
          <Empty title="Nothing here yet">
            {tab === 'active' ? 'A line you start appears here with the days it has been in culture and what it needs next.' : tab === 'frozen' ? 'Lines you freeze down are kept here with their lab item number and their log.' : 'Lines you discard are kept here with their log.'}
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
                    <strong>
                      {line.name}
                      {mark(line.id)}
                    </strong>
                    {days !== null && line.status === 'active' && <span className="num culture-day">Day {days}</span>}
                  </div>
                  {line.status === 'frozen' ? (
                    <div className="culture-now culture-item">{line.lab_item_no ? `#${line.lab_item_no}` : 'No item no.'}</div>
                  ) : (
                    <div className="culture-now">{now ? pc(now.value) : '—'}</div>
                  )}
                  <small>
                    {line.status !== 'active' ? `${line.status === 'frozen' ? 'frozen' : 'discarded'}${line.ended_on ? ` ${line.ended_on}` : ''}` : now ? (now.estimated ? `estimated, counted ${Math.round(now.hours)} h ago` : `counted ${now.hours < 3 ? 'just now' : `${Math.round(now.hours)} h ago`}`) : 'no count yet'}
                    {line.strain ? ` · ${line.strain}` : ''}
                  </small>
                  {line.status === 'active' && <StageLine line={line} logs={logs} />}
                  {line.status === 'active' && (
                    <div className="culture-tags">
                      <Badges line={line} logs={logs} day={day} />
                    </div>
                  )}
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
const isWeekendSplit = (e: CultureLog) => e.kind === 'split' && e.stage === WEEKEND_SPLIT
const logLabel = (e: CultureLog) => (isWeekendSplit(e) ? 'Weekend split' : LOG_LABELS[e.kind])
/** What ?log= may ask for: a kind of entry, or a weekend split. */
type LogAsk = LogKind | 'weekend'

export function CulturePage() {
  const { id } = useParams()
  const { storage } = useStorage()
  const { canWrite, reason } = useCanWrite('culture_lines')
  const { lines, logs } = useCultures(true)
  const { busy, error, run } = useAction()
  const openTab = useOpenTab()
  const [panel, setPanel] = useState<'details' | 'log' | null>(null)
  const [draft, setDraft] = useState<CultureLog | null>(null)
  const [params, setParams] = useSearchParams()
  const experiments = useExperiments().live
  const day = today()
  const hours = useWorkingHours()
  const parasiteLines = useParasiteLines()

  const line = lines.find((l) => l.id === id)
  // "Log split" on Today opens this page with ?log=split (or ?log=weekend): open that entry once the line is here.
  const openLog = useRef<((k: LogAsk) => void) | null>(null)
  const asked = params.get('log') as LogAsk | null
  useEffect(() => {
    if (!asked || !line || !openLog.current || !(asked in LOG_LABELS || asked === 'weekend')) return
    openLog.current(asked)
    setParams({}, { replace: true })
  }, [asked, line, setParams])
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
  const due = statusOf(line, logs, day, hours.days)
  const days = daysIn(line, day)
  const change = (patch: Partial<CultureLine>) => run(() => storage.save('culture_lines', lineRow({ ...line, ...patch })))
  const deadline = splitDeadline(line, mine, new Date())
  const week = carePlan(line, mine, day, new Date(), CARE_DAYS, hours)
  const weekend = weekendPlan(line, mine, new Date(), hours)
  const track = growthTrack(mine, new Date(), line.max_parasitaemia)
  const parasiteLine = lineFor(line, parasiteLines)
  const stageNow = parasiteLine ? predictedStage(parasiteLine, mine) : null
  const usedIn = experiments.filter((x) => x.settings.cultureIds?.includes(line.id))

  const plan =
    now && line.target_parasitaemia
      ? splitPlan({ parasitaemia: now.value, target: line.target_parasitaemia, volume: line.volume_ml ?? 10, haematocrit: line.haematocrit ?? 4 })
      : null

  const addLog = (ask: LogAsk) => {
    const kind: LogKind = ask === 'weekend' ? 'split' : ask
    const base = newLog(line.id, kind)
    if (kind === 'count') base.parasitaemia = now ? Number(now.value.toFixed(2)) : null
    if (ask === 'split' && plan && !('error' in plan)) {
      base.split_factor = Number(plan.factor.toFixed(2))
      base.carried_ml = Number(plan.carryMl.toFixed(2))
      base.total_ml = line.volume_ml
      // The count the split aimed for: the growth chart drops to it.
      base.parasitaemia = line.target_parasitaemia
    }
    if (ask === 'weekend') {
      base.stage = WEEKEND_SPLIT
      base.total_ml = line.volume_ml
      base.note = 'All blood and medium taken off, remnants topped up with fresh blood and medium.'
      const aim = weekend?.target ?? null
      if (aim && now && now.value > aim) {
        base.parasitaemia = aim
        base.split_factor = Number((now.value / aim).toFixed(1))
      }
    }
    if (kind === 'blood') base.lot = line.blood_lot
    if (kind === 'medium') base.lot = line.medium_lot
    setDraft(base)
    setPanel('log')
  }
  openLog.current = addLog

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
        <LabShare kind="culture_lines" id={line.id} />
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
            <dt>Stage now</dt>
            <dd>{stageNow ? stageText(stageNow) : parasiteLine ? 'write a stage against a count' : 'no parasite line set'}</dd>
            <dt>Growth</dt>
            <dd>{rate ? `${rate.toFixed(1)}× per 48 h` : 'needs two counts'}</dd>
            <dt>Blood due</dt>
            <dd>{due.bloodDue ?? 'not scheduled'}</dd>
            <dt>Medium due</dt>
            <dd>{due.mediumDue ?? 'not scheduled'}</dd>
            {line.status === 'active' && (
              <>
                <dt>Split by</dt>
                <dd>{deadline.state === 'due' ? (deadline.reachedAlready ? <span className="late">now, at its maximum</span> : `${fmtWhen(deadline.at)}`) : line.max_parasitaemia ? 'needs counts' : 'no maximum set'}</dd>
              </>
            )}
            {line.status === 'frozen' && (
              <>
                <dt>Lab item no.</dt>
                <dd className="num">{line.lab_item_no ?? '—'}</dd>
              </>
            )}
          </dl>
        </div>
        {line.status !== 'active' && (
          <p className="notice">
            {line.status === 'frozen' ? `Frozen down${line.ended_on ? ` on ${line.ended_on}` : ''}${line.lab_item_no ? `, lab item no. ${line.lab_item_no}` : ''}.` : `Discarded${line.ended_on ? ` on ${line.ended_on}` : ''}.`} No care is planned and no reminders are sent.
          </p>
        )}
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
            <button className="btn" disabled={busy} onClick={() => addLog('weekend')}>
              Weekend split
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

        {line.status === 'active' && weekend && (weekend.needed || weekend.day <= addDays(day, 2)) && (
          <section className="section" aria-labelledby="c-weekend">
            <h2 className="h2" id="c-weekend">
              Weekend
            </h2>
            {weekend.needed ? (
              <div className="weekend-card">
                <p>
                  <strong>Weekend split on {fmtDay(weekend.day)}</strong>
                  {weekend.target ? ` · start from about ${pc(weekend.target)}` : ''}
                </p>
                <p className="hint">{weekend.why}</p>
                <p className="hint">Take off all blood and medium, leave only the remnants in the dish, and top up with fresh blood and medium to {line.volume_ml ?? 10} mL.</p>
                {canWrite && (
                  <div className="actions">
                    <button className="btn sm" disabled={busy} onClick={() => addLog('weekend')}>
                      Log weekend split
                    </button>
                  </div>
                )}
              </div>
            ) : (
              <p className="hint">{weekend.why}</p>
            )}
          </section>
        )}

        {line.status === 'active' && (
          <section className="section" aria-labelledby="c-week">
            <h2 className="h2" id="c-week">
              Coming {CARE_DAYS} days
            </h2>
            {deadline.state === 'due' ? (
              <p className="hint">
                {deadline.reachedAlready
                  ? `It has reached its maximum of ${deadline.max} %: split it now.`
                  : `Reaches its maximum of ${deadline.max} % around ${fmtWhen(deadline.at)}. Reminder on the calendar ${fmtWhen(splitReminderAt(deadline.at))}.`}
              </p>
            ) : (
              <p className="hint">{deadline.why}</p>
            )}
            {week.length === 0 ? (
              <p className="hint">Nothing planned. Set how often it gets blood and medium in Details.</p>
            ) : (
              week.map((i) =>
                i.day === day ? (
                  <CareRow key={`${i.kind}-${i.day}`} item={i} line={line} showName={false} />
                ) : (
                  <div className="row care-row" key={`${i.kind}-${i.day}`}>
                    <span className={`care-dot care-${i.kind}`} aria-hidden="true" />
                    <span className="grow">
                      {CARE_LABELS[i.kind]}
                      {i.movedFrom && <span className="care-moved"> · due {fmtDay(i.movedFrom).slice(0, 3)}, brought forward</span>}
                    </span>
                    <span className="end num muted">{fmtDay(i.day)}</span>
                  </div>
                ),
              )
            )}
          </section>
        )}

        {usedIn.length > 0 && (
          <section className="section" aria-labelledby="c-exps">
            <h2 className="h2" id="c-exps">
              Experiments
            </h2>
            {usedIn.map((x) => (
              <Link className="row link" key={x.id} to={`/experiments/${x.id}`}>
                <span className="num muted">{showCode(x.code)}</span>
                <span className="grow">{x.name}</span>
                <span className="tag idle">{x.status}</span>
              </Link>
            ))}
          </section>
        )}

        <section className="section" aria-labelledby="c-growth">
          <h2 className="h2" id="c-growth">
            Growth
          </h2>
          {curve.length < 2 ? <p className="hint">Two counts draw a curve.</p> : <GrowthChart track={track} target={line.target_parasitaemia} max={line.max_parasitaemia} />}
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
                  <span className="culture-log-kind">{logLabel(e)}</span>
                  <span className="grow">
                    {e.kind === 'count' && e.parasitaemia !== null ? pc(e.parasitaemia) : ''}
                    {e.kind === 'split' && e.split_factor ? `1:${e.split_factor}${e.carried_ml ? ` · carried ${e.carried_ml} mL` : ''}` : ''}
                    {e.kind === 'split' && e.parasitaemia !== null ? ` → ${pc(e.parasitaemia)}` : ''}
                    {(e.kind === 'blood' || e.kind === 'medium') && e.lot ? `lot ${e.lot}` : ''}
                    {e.stage && e.kind !== 'split' ? ` · ${e.stage}` : ''}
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
          title={logLabel(draft)}
          onClose={() => {
            setPanel(null)
            setDraft(null)
          }}
        >
          <LogFields draft={draft} onChange={setDraft} stages={(parasiteLine?.stages ?? []).map((s) => s.name)} />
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
  const parasiteLines = useParasiteLines()
  const [name, setName] = useState(line.name)
  const [freezing, setFreezing] = useState(false)
  const setStatus = (s: CultureStatus) => {
    if (s === line.status && s !== 'frozen') return
    if (s === 'frozen') return setFreezing(true)
    if (s === 'ended' && !confirm(`Discard ${line.name}? Its care and reminders stop. The line and its log are kept under Discarded.`)) return
    onChange({ status: s, ended_on: s === 'active' ? null : (line.ended_on ?? today()) })
  }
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
      <div className="field">
        <label htmlFor="c-parasite">Parasite line</label>
        <select id="c-parasite" className="input" value={line.parasite_line ?? ''} onChange={(e) => onChange({ parasite_line: e.target.value || null })}>
          <option value="">Not set</option>
          {parasiteLines.map((l) => (
            <option key={l.id} value={l.id}>
              {l.name}
            </option>
          ))}
        </select>
        <p className="hint">Its cycle and stages are what the stage prediction uses. Settings → Parasite lines holds them.</p>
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
      </div>
      <div className="row-fields">
        <Num label="Target count" unit="%" value={line.target_parasitaemia} onChange={(target_parasitaemia) => onChange({ target_parasitaemia })} />
        <Num label="Maximum count" unit="%" value={line.max_parasitaemia} onChange={(max_parasitaemia) => onChange({ max_parasitaemia })} />
      </div>
      <p className="hint">
        The maximum is the count it must never pass. From the growth between counts, the page works out the latest time to split, and puts a reminder on the calendar
        three hours before (an hour before the end of the working day if that falls outside it, and Friday afternoon if it falls on the weekend). When it would not last
        the weekend, Friday&rsquo;s job is a weekend split.
      </p>
      <div className="field">
        <label id="c-status">Status</label>
        <div className="choices" role="group" aria-labelledby="c-status">
          {(['active', 'frozen', 'ended'] as CultureStatus[]).map((s) => (
            <button
              key={s}
              type="button"
              aria-pressed={line.status === s}
              disabled={busy}
              onClick={() => setStatus(s)}
            >
              {s === 'active' ? 'In culture' : s === 'frozen' ? 'Frozen down' : 'Discarded'}
            </button>
          ))}
        </div>
        <p className="hint">A line that is not in culture is not counted as due and sends no reminders. Its log is kept.</p>
        {line.status === 'frozen' && (
          <p className="hint">
            Lab item no. {line.lab_item_no ?? 'not entered'} ·{' '}
            <button type="button" className="linkbtn" onClick={() => setFreezing(true)}>
              Change
            </button>
          </p>
        )}
      </div>
      {freezing && (
        <FreezeDialog
          line={line}
          onCancel={() => setFreezing(false)}
          onSave={(lab_item_no, ended_on) => {
            setFreezing(false)
            onChange({ status: 'frozen', lab_item_no, ended_on })
          }}
        />
      )}
      <div className="field">
        <label htmlFor="c-notes">Notes</label>
        <textarea id="c-notes" className="input" rows={4} defaultValue={line.notes ?? ''} onBlur={(e) => onChange({ notes: e.target.value || null })} />
      </div>
    </div>
  )
}

function LogFields({ draft, onChange, stages = [] }: { draft: CultureLog; onChange: (d: CultureLog) => void; stages?: string[] }) {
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
          <div className="field">
            <label htmlFor="l-stage">Stage</label>
            <input id="l-stage" className="input" list="culture-stages" value={draft.stage ?? ''} onChange={(e) => set({ stage: e.target.value || null })} />
            <datalist id="culture-stages">
              {stages.map((s) => (
                <option key={s} value={s} />
              ))}
            </datalist>
          </div>
        </div>
      )}
      {draft.kind === 'split' && (
        <>
          <div className="field">
            <label id="l-style">Kind of split</label>
            <div className="choices" role="group" aria-labelledby="l-style">
              <button type="button" aria-pressed={draft.stage !== WEEKEND_SPLIT} onClick={() => set({ stage: null })}>
                Ordinary
              </button>
              <button type="button" aria-pressed={draft.stage === WEEKEND_SPLIT} onClick={() => set({ stage: WEEKEND_SPLIT })}>
                Weekend split
              </button>
            </div>
          </div>
          <div className="row-fields">
            <Num label="Count after" unit="%" value={draft.parasitaemia} onChange={(parasitaemia) => set({ parasitaemia })} />
            <Num label="Diluted" unit="fold" value={draft.split_factor} onChange={(split_factor) => set({ split_factor })} />
          </div>
          <div className="row-fields">
            {draft.stage !== WEEKEND_SPLIT && <Num label="Carried over" unit="mL" value={draft.carried_ml} onChange={(carried_ml) => set({ carried_ml })} />}
            <Num label="New volume" unit="mL" value={draft.total_ml} onChange={(total_ml) => set({ total_ml })} />
          </div>
          {draft.stage === WEEKEND_SPLIT && (
            <p className="hint">
              All blood and medium off, only the remnants left in the dish, then fresh blood and medium. The count after is the estimate it starts from; log a count on
              the first day back to put the curve right.
            </p>
          )}
        </>
      )}
      {(draft.kind === 'blood' || draft.kind === 'medium') && <Text label="Lot" value={draft.lot} onChange={(lot) => set({ lot })} />}
      <div className="field">
        <label htmlFor="l-note">Note</label>
        <textarea id="l-note" className="input" rows={3} value={draft.note ?? ''} onChange={(e) => set({ note: e.target.value || null })} />
      </div>
      {draft.kind === 'split' && <p className="hint">A split counts as fresh blood and medium, so both schedules start again from here. The growth chart drops to the count after.</p>}
    </div>
  )
}

const fmtWhen = (d: Date) => `${d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })}, ${d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}`
const fmtDay = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })

/** Freezing a line down asks where the vial went: its item number in the lab's own inventory. */
export function FreezeDialog({ line, onSave, onCancel }: { line: CultureLine; onSave: (labItemNo: string | null, frozenOn: string) => void; onCancel: () => void }) {
  const [no, setNo] = useState(line.lab_item_no ?? '')
  const [on, setOn] = useState(line.status === 'frozen' && line.ended_on ? line.ended_on : today())
  useEffect(() => {
    const key = (e: KeyboardEvent) => e.key === 'Escape' && onCancel()
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [onCancel])
  return (
    <>
      <div className="modal-scrim" onClick={onCancel} aria-hidden="true" />
      <form
        className="modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="freeze-title"
        onSubmit={(e) => {
          e.preventDefault()
          onSave(no.trim() || null, on || today())
        }}
      >
        <h2 className="h2" id="freeze-title">
          Freeze down {line.name}
        </h2>
        <p className="hint">The line moves to Frozen down with its log. Its care and reminders stop.</p>
        <div className="field">
          <label htmlFor="freeze-no">Lab item number</label>
          <input id="freeze-no" className="input keepcase" autoFocus value={no} maxLength={120} placeholder="e.g. PF-0421" onChange={(e) => setNo(e.target.value)} />
          <p className="hint">The number in the lab&rsquo;s own inventory, so the vial can be found again.</p>
        </div>
        <div className="field">
          <label htmlFor="freeze-on">Frozen on</label>
          <input id="freeze-on" className="input" type="date" value={on} onChange={(e) => setOn(e.target.value)} />
        </div>
        <div className="actions">
          <button className="btn primary" type="submit">
            Freeze down
          </button>
          <button className="btn" type="button" onClick={onCancel}>
            Cancel
          </button>
        </div>
      </form>
    </>
  )
}


// ------------------------------------------------------------------ stages

/**
 * The stage a culture is in now (V2.28.0), from the last count that carried
 * one. Null when no stage was ever written down, or the last one is too old
 * to carry forward.
 */
export function predictedStage(line: ParasiteLine, log: CultureLog[], now = new Date()) {
  const seen = log.filter((e) => !e.deleted_at && e.stage && e.stage !== WEEKEND_SPLIT).at(-1)
  return seen ? predictStage(line, { stage: seen.stage as string, at: seen.at }, now) : null
}

/** The predicted stage under a card in the list. */
function StageLine({ line, logs }: { line: CultureLine; logs: CultureLog[] }) {
  const lines = useParasiteLines()
  const parasite = lineFor(line, lines)
  const p = parasite ? predictedStage(parasite, logOf(line.id, logs)) : null
  if (!p) return null
  return <small className="muted">{p.stage.name}, estimated</small>
}
