import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { compareCodes, EXPERIMENT_STATUSES, projectTree, type Experiment, type ExperimentStatus, type Project } from '../domain/projects'
import { showCode } from '../domain/codes'
import { Empty, PageHead } from '../pages/Page'
import { Chip, useExperiments, useProjects, useTemplates } from '../projects/ProjectsPages'
import { useOpenTab } from '../shell/tabs'
import { useCanAuthor, useStorage } from '../storage/StorageProvider'
import { OFFLOADED_MESSAGE } from '../storage/offload'

// Every experiment in the lab book on one page. The project pages answer
// "what is in this project"; this one answers "what am I running", which is
// the question you have when you sit down and do not yet know where it lives.

const STATUS_TAG: Record<string, string> = { running: 'live', planned: 'idle', done: 'ok', cancelled: 'warn' }
const fmtDate = (d: string | null) => (d ? new Date(`${d}T12:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '')

type Group = 'project' | 'status' | 'month' | 'none'
type Sort = 'code' | 'date' | 'name' | 'status'

const SORTS: { id: Sort; label: string }[] = [
  { id: 'code', label: 'Code' },
  { id: 'date', label: 'Planned date' },
  { id: 'name', label: 'Name' },
  { id: 'status', label: 'Status' },
]
const GROUPS: { id: Group; label: string }[] = [
  { id: 'project', label: 'Project' },
  { id: 'status', label: 'Status' },
  { id: 'month', label: 'Month' },
  { id: 'none', label: 'Nothing' },
]

const monthOf = (d: string | null) => (d ? new Date(`${d}T12:00:00`).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' }) : 'No date')

export function ExperimentsPage() {
  const experiments = useExperiments().live
  const projects = useProjects().live
  const { storage } = useStorage()
  // On the phone, experiments of an offloaded project are not here: say where they went.
  const offloaded = storage.role === 'viewer' ? projects.filter((p) => p.offloaded_at).sort((a, b) => compareCodes(a.code, b.code)) : []
  const templates = useTemplates()
  const { canAuthor } = useCanAuthor()
  const openTab = useOpenTab()
  const [q, setQ] = useState('')
  const [status, setStatus] = useState<'all' | ExperimentStatus>('all')
  const [project, setProject] = useState('all')
  const [group, setGroup] = useState<Group>('project')
  const [sort, setSort] = useState<Sort>('code')

  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase()
    const list = experiments.filter((x) => {
      if (status !== 'all' && x.status !== status) return false
      if (project !== 'all' && x.project_id !== project) return false
      if (!needle) return true
      const p = projects.find((p) => p.id === x.project_id)
      return `${showCode(x.code)} ${x.name} ${p?.name ?? ''} ${x.notes ?? ''}`.toLowerCase().includes(needle)
    })
    const by: Record<Sort, (a: Experiment, b: Experiment) => number> = {
      code: (a, b) => compareCodes(a.code, b.code),
      // Undated last, then soonest first.
      date: (a, b) => (a.planned_date ?? '9999').localeCompare(b.planned_date ?? '9999') || compareCodes(a.code, b.code),
      name: (a, b) => a.name.localeCompare(b.name),
      status: (a, b) => EXPERIMENT_STATUSES.indexOf(a.status) - EXPERIMENT_STATUSES.indexOf(b.status) || compareCodes(a.code, b.code),
    }
    return [...list].sort(by[sort])
  }, [experiments, projects, q, status, project, sort])

  const groups = useMemo(() => groupOf(shown, group, projects), [shown, group, projects])

  return (
    <>
      <PageHead
        crumb="Experiments"
        title="Experiments"
        actions={
          canAuthor ? (
            <button className="btn primary" onClick={() => openTab('/experiments/new', 'New experiment')}>
              New experiment
            </button>
          ) : null
        }
      />
      <div className="page">
        <div className="filterbar">
          <input className="input grow" type="search" aria-label="Search experiments" placeholder="Search experiments" value={q} onChange={(e) => setQ(e.target.value)} />
          <select className="input" aria-label="Status" value={status} onChange={(e) => setStatus(e.target.value as 'all' | ExperimentStatus)}>
            <option value="all">Any status</option>
            {EXPERIMENT_STATUSES.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
          <select className="input" aria-label="Project" value={project} onChange={(e) => setProject(e.target.value)}>
            <option value="all">Any project</option>
            {projectTree(projects).map(({ project: p, depth }) => (
              <option key={p.id} value={p.id}>
                {'— '.repeat(depth)}
                {showCode(p.code)} {p.name}
              </option>
            ))}
          </select>
          <select className="input" aria-label="Sort by" value={sort} onChange={(e) => setSort(e.target.value as Sort)}>
            {SORTS.map((s) => (
              <option key={s.id} value={s.id}>
                Sort: {s.label}
              </option>
            ))}
          </select>
          <select className="input" aria-label="Group by" value={group} onChange={(e) => setGroup(e.target.value as Group)}>
            {GROUPS.map((g) => (
              <option key={g.id} value={g.id}>
                Group: {g.label}
              </option>
            ))}
          </select>
        </div>

        {shown.length === 0 ? (
          <Empty title={experiments.length ? 'Nothing matches' : 'No experiments yet'}>
            {experiments.length ? 'Try a wider filter.' : 'Experiments live inside a project. Start one with New experiment.'}
          </Empty>
        ) : (
          groups.map(([name, list]) => (
            <section className="section" key={name} aria-label={name}>
              {group !== 'none' && <h2 className="h2">{name}</h2>}
              {list.map((x) => {
                const p = projects.find((p) => p.id === x.project_id)
                const t = templates.find((t) => t.templateId === x.protocol_template_id)
                return (
                  <Link className="row link" key={x.id} to={`/experiments/${x.id}`}>
                    <Chip colour={p?.colour ?? '#0b0b0b'} label={showCode(x.code)} />
                    <span className="grow strong">{x.name}</span>
                    {t && <span className="muted ellipsis">{t.latest.name}</span>}
                    <span className={`tag ${STATUS_TAG[x.status]}`}>{x.status}</span>
                    <span className="end muted num nowrap">{fmtDate(x.planned_date)}</span>
                  </Link>
                )
              })}
            </section>
          ))
        )}
        {offloaded.length > 0 && (
          <section className="section" aria-label="Offloaded projects">
            <h2 className="h2">Offloaded</h2>
            {offloaded.map((p) => (
              <Link className="row link" key={p.id} to={`/projects/${p.id}`}>
                <Chip colour={p.colour} label={showCode(p.code)} />
                <span className="grow strong">{p.name}</span>
                <span className="muted small">{OFFLOADED_MESSAGE}</span>
              </Link>
            ))}
          </section>
        )}
      </div>
    </>
  )
}

/** Keeps the sorted order inside each group, and the first-seen order between them. */
function groupOf(list: Experiment[], group: Group, projects: Project[]): [string, Experiment[]][] {
  if (group === 'none') return [['All', list]]
  const key = (x: Experiment) => {
    if (group === 'status') return x.status
    if (group === 'month') return monthOf(x.planned_date)
    const p = projects.find((p) => p.id === x.project_id)
    return p ? `${showCode(p.code)} ${p.name}` : 'No project'
  }
  const out = new Map<string, Experiment[]>()
  for (const x of list) out.set(key(x), [...(out.get(key(x)) ?? []), x])
  return [...out.entries()]
}
