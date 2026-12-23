import { COMPUTER } from '../lib/platform'
import { useMemo, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { eventRow, planExperiment, today } from '../domain/calendar'
import { showCode } from '../domain/codes'
import { experimentRow, nextExperimentCode, projectTree, type Experiment, type ExperimentSettings } from '../domain/projects'
import { useAction } from '../lib/useAction'
import { Empty, PageHead } from '../pages/Page'
import { useEvents } from '../plan/usePlan'
import { useExperiments, useProjects, useTemplates } from '../projects/ProjectsPages'
import { useCanAuthor, useStorage } from '../storage/StorageProvider'
import { Shared } from '../sharing/Shared'
import { offersOf, RunSettingsFields } from './RunSettings'
import { planData } from './ExperimentPlan'
import { taskRow } from '../domain/tasks'
import { useWorkingHours } from '../lib/workingHoursStore'
import { isWorkDay, workDayOnOrAfter } from '../domain/workTime'

// Starting an experiment, on a page of its own rather than in a row at the
// bottom of a list. Everything you know at the start goes in at the start:
// which project, when, which protocol, and why you are doing it. The page is
// deliberately the same shape as the experiment you end up on.

export function NewExperimentPage() {
  const [params] = useSearchParams()
  // Started from a project shared with you: it goes in there, among theirs.
  return (
    <Shared kind="projects" id={params.get('project') ?? undefined}>
      <NewExperiment />
    </Shared>
  )
}

function NewExperiment() {
  const [params] = useSearchParams()
  const navigate = useNavigate()
  const { storage } = useStorage()
  const { canAuthor, reason } = useCanAuthor()
  const { busy, error, run } = useAction()
  const projects = useProjects().live
  const allExperiments = useExperiments().all
  const templates = useTemplates()
  const events = useEvents()

  const tree = useMemo(() => projectTree(projects), [projects])
  const [project, setProject] = useState(params.get('project') ?? '')
  const [name, setName] = useState('')
  const hours = useWorkingHours()
  // A new experiment is planned for the next day you are in the lab.
  const [date, setDate] = useState(() => params.get('day') ?? workDayOnOrAfter(today(), hours))
  const [template, setTemplate] = useState('')
  const [intro, setIntro] = useState('')
  const [onCalendar, setOnCalendar] = useState(true)
  const [settings, setSettings] = useState<ExperimentSettings>({})

  // The list arrives a tick after the page does, so fall back to the first
  // project rather than leaving the form pointing at nothing.
  const chosen = projects.find((p) => p.id === project) ?? projects[0]
  const code = chosen ? nextExperimentCode(chosen.code, allExperiments.filter((x) => x.project_id === chosen.id)) : ''
  // What the chosen protocol brings with it: the days it spans, and the kit,
  // timers and tables the run will involve.
  const offers = useMemo(() => {
    const t = templates.find((t) => t.templateId === template)
    const v = t?.runnable ?? t?.latest
    return offersOf(v?.modules ?? [])
  }, [templates, template])
  const dayLabels = offers.days

  const create = () =>
    run(async () => {
      if (!chosen || !name.trim()) return
      const x: Experiment = {
        id: crypto.randomUUID(),
        project_id: chosen.id,
        code,
        name: name.trim(),
        status: 'planned',
        planned_date: date || null,
        protocol_template_id: template || null,
        notes: intro.trim() || null,
        results: '',
        settings,
      }
      await storage.save('experiments', experimentRow(x))
      if (onCalendar && x.planned_date) {
        const plan = planData(x, templates, hours)
        const { events: made, tasks: todo } = planExperiment(x, plan.timeline, events, { equipment: plan.equipment, remindDaysBefore: x.settings.remindDaysBefore, hours })
        for (const e of made) await storage.save('calendar_events', eventRow(e))
        for (const t of todo) await storage.save('tasks', taskRow(t))
      }
      navigate(`/experiments/${x.id}`, { replace: true })
    })

  if (!canAuthor)
    return (
      <>
        <PageHead crumb="Experiments" title="New experiment" />
        <div className="page">
          <Empty title="Not on this device">{reason ?? `Experiments are started on the ${COMPUTER}.`}</Empty>
        </div>
      </>
    )

  return (
    <>
      <PageHead crumb="Experiments" title="New experiment" tabTitle="New experiment" />
      <div className="page">
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        {projects.length === 0 ? (
          <Empty title="Make a project first">An experiment lives inside a project, and takes its number from one.</Empty>
        ) : (
          <section className="section">
            <h2 className="h2">The plan</h2>
            <div className="stack" style={{ paddingTop: 14 }}>
              <div className="grid2">
                <div className="field">
                  <label htmlFor="nx-project">Project</label>
                  <select id="nx-project" className="input" value={chosen?.id ?? ''} onChange={(e) => setProject(e.target.value)}>
                    {tree.map(({ project: p, depth }) => (
                      <option key={p.id} value={p.id}>
                        {'— '.repeat(depth)}
                        {showCode(p.code)} {p.name}
                      </option>
                    ))}
                  </select>
                  <p className="hint">This experiment will be {showCode(code) || '—'}.</p>
                </div>
                <div className="field">
                  <label htmlFor="nx-date">Planned date</label>
                  <input id="nx-date" className="input" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
                  {date && !isWorkDay(date, hours) && <p className="hint">That is outside your working days (Settings → Working hours).</p>}
                </div>
              </div>
              <div className="field">
                <label htmlFor="nx-name">Name</label>
                <input id="nx-name" className="input" autoFocus placeholder="Sorbitol sync of 3D7" value={name} onChange={(e) => setName(e.target.value)} />
              </div>
              <div className="field">
                <label htmlFor="nx-protocol">Protocol</label>
                <select id="nx-protocol" className="input" value={template} onChange={(e) => setTemplate(e.target.value)}>
                  <option value="">Decide later</option>
                  {templates.filter((t) => !t.archived).map((t) => (
                    <option key={t.templateId} value={t.templateId}>
                      {t.latest.name}
                      {t.runnable ? ` · v${t.runnable.version_no} ready to run` : ' · not locked yet'}
                    </option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label htmlFor="nx-intro">What you are doing, and why</label>
                <textarea
                  id="nx-intro"
                  className="input"
                  rows={5}
                  placeholder="The question this answers, what it follows on from, and what would count as an answer."
                  value={intro}
                  onChange={(e) => setIntro(e.target.value)}
                />
                <p className="hint">This is the first thing in the export, and the thing you will be glad of in six months.</p>
              </div>
              <div className="field">
                <label className="checkline">
                  <input type="checkbox" checked={onCalendar} onChange={(e) => setOnCalendar(e.target.checked)} /> Put it on the calendar
                </label>
                <p className="hint">
                  {dayLabels.length
                    ? `${dayLabels.length} entries, one per day marker in the protocol: ${dayLabels.join(', ')}.`
                    : 'One entry on the planned date. A protocol with day markers makes one entry per day.'}
                </p>
              </div>
            </div>
          </section>
        )}
        {projects.length > 0 && (
          <section className="section">
            <h2 className="h2">Setting it up</h2>
            <RunSettingsFields settings={settings} offers={offers} hasDate={!!date} onChange={setSettings} idPrefix="nx" />
          </section>
        )}
        {projects.length > 0 && (
          <section className="section">
            <div className="stack" style={{ paddingTop: 14 }}>
              <div className="actions">
                <button className="btn primary" disabled={busy || !name.trim() || !chosen} onClick={() => void create()}>
                  Create experiment
                </button>
                <button className="btn" onClick={() => navigate(-1)}>
                  Cancel
                </button>
              </div>
            </div>
          </section>
        )}
      </div>
    </>
  )
}
