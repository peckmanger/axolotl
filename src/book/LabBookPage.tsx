import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { isOpen, snapshotOf, stepsOf, type RunStatus } from '../domain/runs'
import { showCode } from '../domain/codes'
import { projectTree } from '../domain/projects'
import { Empty, PageHead } from '../pages/Page'
import { Chip, useExperiments, useProjects } from '../projects/ProjectsPages'
import { useRuns, type RunView } from '../runs/useRuns'

// The lab book: every run, with the search, filters and sorting the
// Experiments page has, so "the Gibson I ran in October" is two keystrokes.

type Sort = 'newest' | 'oldest' | 'name' | 'experiment' | 'deviations'
type Group = 'month' | 'experiment' | 'protocol' | 'status' | 'none'
type When = 'all' | '7' | '30' | '90' | '365'

const SORTS: { id: Sort; label: string }[] = [
  { id: 'newest', label: 'Newest first' },
  { id: 'oldest', label: 'Oldest first' },
  { id: 'name', label: 'Protocol name' },
  { id: 'experiment', label: 'Experiment' },
  { id: 'deviations', label: 'Most deviations' },
]
const GROUPS: { id: Group; label: string }[] = [
  { id: 'month', label: 'Month' },
  { id: 'experiment', label: 'Experiment' },
  { id: 'protocol', label: 'Protocol' },
  { id: 'status', label: 'Status' },
  { id: 'none', label: 'Nothing' },
]
const WHENS: { id: When; label: string }[] = [
  { id: 'all', label: 'Any time' },
  { id: '7', label: 'Last 7 days' },
  { id: '30', label: 'Last 30 days' },
  { id: '90', label: 'Last 3 months' },
  { id: '365', label: 'Last year' },
]
const STATUSES: RunStatus[] = ['running', 'paused', 'finished', 'abandoned']

const fmt = (iso: string) => new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })
const monthOf = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' })
const deviations = (r: RunView) => r.state.notes.filter((n) => n.kind === 'deviation').length

export interface BookFilter {
  q: string
  status: 'all' | RunStatus
  project: string
  when: When
  deviationsOnly: boolean
  sort: Sort
}

/** The runs a filter keeps, in its order. Pure, so it is tested on its own. */
export function filterRuns(
  runs: RunView[],
  f: BookFilter,
  lookup: { experiment: (id: string | null) => { code: string; name: string; project_id: string | null } | undefined; projectName: (id: string | null) => string },
  now = Date.now(),
): RunView[] {
  const needle = f.q.trim().toLowerCase()
  const since = f.when === 'all' ? 0 : now - Number(f.when) * 86_400_000
  const expOf = (r: RunView) => lookup.experiment(r.run.experiment_ref)
  const list = runs.filter((r) => {
    if (f.status !== 'all' && r.run.status !== f.status) return false
    if (since && new Date(r.run.started_at).getTime() < since) return false
    if (f.deviationsOnly && !deviations(r)) return false
    const x = expOf(r)
    if (f.project !== 'all' && x?.project_id !== f.project) return false
    if (!needle) return true
    const v = snapshotOf(r.run)
    const notes = r.state.notes.map((n) => String(n.body.text ?? '')).join(' ')
    const hay = `${v.name} v${v.version_no} ${x ? `${showCode(x.code)} ${x.name}` : ''} ${lookup.projectName(x?.project_id ?? null)} ${r.run.device ?? ''} ${r.run.status} ${notes}`
    return hay.toLowerCase().includes(needle)
  })
  const name = (r: RunView) => snapshotOf(r.run).name
  const by: Record<Sort, (a: RunView, b: RunView) => number> = {
    newest: (a, b) => b.run.started_at.localeCompare(a.run.started_at),
    oldest: (a, b) => a.run.started_at.localeCompare(b.run.started_at),
    name: (a, b) => name(a).localeCompare(name(b)) || b.run.started_at.localeCompare(a.run.started_at),
    experiment: (a, b) => (expOf(a)?.name ?? '￿').localeCompare(expOf(b)?.name ?? '￿') || b.run.started_at.localeCompare(a.run.started_at),
    deviations: (a, b) => deviations(b) - deviations(a) || b.run.started_at.localeCompare(a.run.started_at),
  }
  return [...list].sort(by[f.sort])
}

export function LabBookPage() {
  const runs = useRuns()
  const experiments = useExperiments().live
  const projects = useProjects().live
  const [f, setF] = useState<BookFilter>({ q: '', status: 'all', project: 'all', when: 'all', deviationsOnly: false, sort: 'newest' })
  const [group, setGroup] = useState<Group>('month')
  const set = <K extends keyof BookFilter>(k: K, v: BookFilter[K]) => setF((x) => ({ ...x, [k]: v }))

  const experiment = (id: string | null) => (id ? experiments.find((x) => x.id === id) : undefined)
  const projectName = (id: string | null) => projects.find((p) => p.id === id)?.name ?? ''
  const shown = useMemo(
    () => filterRuns(runs, f, { experiment, projectName }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [runs, f, experiments, projects],
  )
  const groups = useMemo(() => {
    if (group === 'none') return [['All runs', shown]] as [string, RunView[]][]
    const key = (r: RunView) => {
      if (group === 'month') return monthOf(r.run.started_at)
      if (group === 'status') return r.run.status
      if (group === 'protocol') return snapshotOf(r.run).name
      const x = experiment(r.run.experiment_ref)
      return x ? `${showCode(x.code)} ${x.name}` : 'No experiment'
    }
    const out = new Map<string, RunView[]>()
    for (const r of shown) out.set(key(r), [...(out.get(key(r)) ?? []), r])
    return [...out.entries()]
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shown, group, experiments])

  const filtered = f.q || f.status !== 'all' || f.project !== 'all' || f.when !== 'all' || f.deviationsOnly

  return (
    <>
      <PageHead crumb="Lab book" title="Runs" />
      <div className="page">
        {runs.length === 0 ? (
          <Empty title="No runs yet">Start a run from an experiment or a locked protocol. Each run keeps a frozen copy of the protocol and everything you log, and is written into your folder under lab-book/runs.</Empty>
        ) : (
          <>
            <div className="filterbar">
              <input className="input grow" type="search" aria-label="Search the lab book" placeholder="Search protocol, experiment, notes" value={f.q} onChange={(e) => set('q', e.target.value)} />
              <select className="input" aria-label="Status" value={f.status} onChange={(e) => set('status', e.target.value as BookFilter['status'])}>
                <option value="all">Any status</option>
                {STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {s[0].toUpperCase() + s.slice(1)}
                  </option>
                ))}
              </select>
              <select className="input" aria-label="Project" value={f.project} onChange={(e) => set('project', e.target.value)}>
                <option value="all">Any project</option>
                {projectTree(projects).map(({ project: p, depth }) => (
                  <option key={p.id} value={p.id}>
                    {'— '.repeat(depth)}
                    {showCode(p.code)} {p.name}
                  </option>
                ))}
              </select>
              <select className="input" aria-label="When" value={f.when} onChange={(e) => set('when', e.target.value as When)}>
                {WHENS.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.label}
                  </option>
                ))}
              </select>
              <select className="input" aria-label="Sort by" value={f.sort} onChange={(e) => set('sort', e.target.value as Sort)}>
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
              <label className="checkline">
                <input type="checkbox" checked={f.deviationsOnly} onChange={(e) => set('deviationsOnly', e.target.checked)} /> With deviations
              </label>
            </div>
            <p className="muted small" style={{ margin: '-16px 0 0' }} aria-live="polite">
              {filtered ? `${shown.length} of ${runs.length} runs` : `${runs.length} run${runs.length === 1 ? '' : 's'}`}
            </p>
            {shown.length === 0 ? (
              <Empty title="Nothing matches">Try a wider filter.</Empty>
            ) : (
              groups.map(([name, list]) => (
                <section className="section" key={name} aria-label={name}>
                  {group !== 'none' && <h2 className="h2">{name}</h2>}
                  {list.map((r) => {
                    const { run, state } = r
                    const v = snapshotOf(run)
                    const steps = stepsOf(v).length
                    const dev = deviations(r)
                    const x = experiment(run.experiment_ref)
                    const p = projects.find((p) => p.id === x?.project_id)
                    return (
                      <Link className="row link" key={run.id} to={`/runs/${run.id}`}>
                        {x && <Chip colour={p?.colour ?? '#0b0b0b'} label={showCode(x.code)} />}
                        <span className="grow">
                          <span className="strong">{v.name}</span> <span className="muted">v{v.version_no}</span>
                          <span className="muted small" style={{ display: 'block' }}>
                            {fmt(run.started_at)}
                            {x ? ` · ${x.name}` : ''}
                            {run.device ? ` · ${run.device}` : ''}
                          </span>
                        </span>
                        {dev > 0 && <span className="tag warn">{dev} deviation{dev === 1 ? '' : 's'}</span>}
                        <span className="num muted nowrap">
                          {state.done.size}/{steps}
                        </span>
                        <span className={`tag ${isOpen(run) ? 'live' : run.status === 'finished' ? 'ok' : 'warn'}`}>{run.status}</span>
                      </Link>
                    )
                  })}
                </section>
              ))
            )}
          </>
        )}
      </div>
    </>
  )
}
