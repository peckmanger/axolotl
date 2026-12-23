import { useMemo } from 'react'
import { Link } from 'react-router-dom'
import { blocksOf, versionsOf } from '../domain/experimentBuild'
import { groupTemplates, toVersion } from '../domain/protocols'
import { experimentProtocols } from '../domain/projects'
import { localToday, toLot, toReagent } from '../domain/reagents'
import { newTask, taskRow, toTask } from '../domain/tasks'
import { PREP_KINDS, prepAhead, prepSummary, prepTaskTitle, type PrepItem } from '../domain/prepAhead'
import { useAction } from '../lib/useAction'
import { usePrepSettings } from '../lib/prepStore'
import { useWorkingHours } from '../lib/workingHoursStore'
import { useRecipes } from '../recipes/useRecipes'
import { useCanWrite, useRecords, useStorage } from '../storage/StorageProvider'
import { useExperiments } from '../projects/ProjectsPages'

// The Prep-ahead pane (V2.27.0): shown above a week in the plan overview. It
// answers one question — what has to be made, ordered or booked before these
// days, and by when — and every line can become a to-do in one click, so the
// answer does not only live on this screen.

export function usePrepList(days: string[]): PrepItem[] {
  const rules = usePrepSettings()
  const hours = useWorkingHours()
  const recipes = useRecipes()
  const reagentRecords = useRecords('reagents', { lab: true })
  const lotRecords = useRecords('reagent_lots', { lab: true })
  const taskRecords = useRecords('tasks')
  const versionRecords = useRecords('protocol_versions', { lab: true, shared: true })
  const experiments = useExperiments().live
  const today = localToday()

  return useMemo(() => {
    const templates = groupTemplates(versionRecords.map((r) => toVersion(r.data)))
    return prepAhead({
      today,
      days,
      experiments: experiments
        .filter((x) => x.planned_date && days.includes(x.planned_date) && x.status !== 'cancelled' && x.status !== 'done')
        .map((x) => ({
          id: x.id,
          name: x.name,
          day: x.planned_date as string,
          versions: versionsOf(templates, experimentProtocols(x), blocksOf(x)).map((v) => ({ name: v.name, modules: v.modules })),
        })),
      recipes,
      reagents: reagentRecords.map((r) => toReagent(r.data)),
      lots: lotRecords.map((r) => toLot(r.data)),
      tasks: taskRecords.map((r) => toTask(r.data)),
      hours,
      rules,
    })
  }, [today, days, experiments, recipes, reagentRecords, lotRecords, taskRecords, versionRecords, hours, rules])
}

export function PrepAhead({ days }: { days: string[] }) {
  const { show } = usePrepSettings()
  const items = usePrepList(days)
  const { storage } = useStorage()
  const { canWrite } = useCanWrite('tasks')
  const { busy, error, run } = useAction()

  if (!show || items.length === 0) return null

  const makeTask = (item: PrepItem) =>
    run(async () => {
      await storage.save('tasks', taskRow({ ...newTask(prepTaskTitle(item), null, item.byDay), notes: item.why }))
    })

  return (
    <section className="section prep" aria-label="Prep-ahead">
      <div className="card-head">
        <h2 className="h2">Before these days</h2>
        <span className="muted">{prepSummary(items)}</span>
      </div>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {PREP_KINDS.map((kind) => {
        const mine = items.filter((i) => i.kind === kind.id)
        if (!mine.length) return null
        return (
          <div key={kind.id}>
            <div className="navlbl">{kind.label}</div>
            {mine.map((item) => (
              <div className="row" key={item.id}>
                <span className="grow">
                  <Link className="strong" to={item.to}>
                    {item.what}
                  </Link>
                  <small className="muted block">{item.why}</small>
                </span>
                <span className={`num nowrap${item.late ? ' late' : ''}`}>by {item.byDay}</span>
                {item.task ? (
                  <span className={`tag ${item.task.done ? 'ok' : 'idle'}`}>{item.task.done ? 'done' : 'on your list'}</span>
                ) : (
                  canWrite && (
                    <button className="linkbtn" disabled={busy} onClick={() => void makeTask(item)}>
                      Add to-do
                    </button>
                  )
                )}
              </div>
            ))}
          </div>
        )
      })}
      <p className="hint">
        Worked out from the experiments planned in these days, the recipes their protocols use, the lots on your shelf and the equipment the protocols say to
        book. The lead times are yours to set in <Link to="/settings/prep">Settings → Prep-ahead</Link>.
      </p>
    </section>
  )
}
