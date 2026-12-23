import { LabShare, useLabMark } from '../lab/LabShare'
import { COMPUTER } from '../lib/platform'
import { useMemo, useState, type FormEvent, type ReactNode } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { dnaSectionOf, moduleSummary, stepGroups, type ViewCtx } from '../domain/modules'
import { allFolders, allTags, archiveTemplate, filterTemplates, inLibrary, newProtocol, duplicateProtocol, nextDraft, sortTemplates, TEMPLATE_SORTS, versionRow, type ProtocolVersion, type Template, type TemplateSort, type TemplateState } from '../domain/protocols'
import { useAction } from '../lib/useAction'
import { protocolDoc } from '../export/document'
import { ExportButton } from '../export/ExportPanel'
import { SheetButton } from '../export/SheetButton'
import { sheetDoc } from '../export/sheet'
import { Empty, PageHead } from '../pages/Page'
import { useTemplates } from '../projects/ProjectsPages'
import { Shared, SharedStrip } from '../sharing/Shared'
import { ShareButton } from '../sharing/ShareDialog'
import { useCanAuthor, useCanAuthorOwn, useOther, useRecords, useStorage } from '../storage/StorageProvider'
import { Builder } from './Builder'
import { ProtocolTimeline } from '../plan/Timeline'
import { ModuleView, TypeMark } from './ModuleView'
import { ProtocolModules } from './Conditions'
import { startRun } from '../runs/startRun'

// ------------------------------------------------------------------ library

function FolderTree({ folders, value, onChange, counts }: { folders: string[]; value: string | null; onChange: (f: string | null) => void; counts: (f: string | null) => number }) {
  const item = (f: string | null, label: string, depth = 0) => (
    <button key={f ?? '*'} type="button" className={`tree-item${value === f ? ' on' : ''}`} style={{ paddingLeft: 10 + depth * 14 }} onClick={() => onChange(f)} aria-pressed={value === f}>
      <span className="grow ellipsis">{label}</span>
      <span className="num muted">{counts(f)}</span>
    </button>
  )
  return (
    <nav className="tree" aria-label="Protocol folders">
      {item(null, 'All protocols')}
      {folders.map((f) => item(f, f.split('/').pop()!, f.split('/').length))}
      {item('', 'Not in a folder')}
    </nav>
  )
}

export function ProtocolsPage() {
  const { storage } = useStorage()
  const { canAuthor, reason } = useCanAuthor()
  const all = useTemplates()
  const mark = useLabMark('protocol_versions')
  // What one person shares with you is on the Shared with me page, not in here.
  const library = new Set(useRecords('protocol_versions', { lab: true }).map((r) => String(r.data.template_id)))
  const templates = inLibrary(all).filter((t) => library.has(t.templateId))
  const archived = all.filter((t) => t.archived && library.has(t.templateId)).length
  const [params, setParams] = useSearchParams()
  const folder = params.has('folder') ? params.get('folder') : null
  const [tags, setTags] = useState<string[]>([])
  const [search, setSearch] = useState('')
  const [state, setState] = useState<TemplateState>('all')
  const [sort, setSort] = useState<TemplateSort>('name')
  const { busy, error, run } = useAction()
  const navigate = useNavigate()

  const folders = useMemo(() => allFolders(templates), [templates])
  const tagList = useMemo(() => allTags(templates), [templates])
  const shown = sortTemplates(filterTemplates(templates, { folder, tags, search, state }), sort)
  const setFolder = (f: string | null) => setParams(f === null ? {} : { folder: f }, { replace: true })

  const create = (e?: FormEvent) => {
    e?.preventDefault()
    void run(async () => {
      const v = newProtocol('Untitled protocol', folder || null)
      await storage.save('protocol_versions', versionRow(v))
      navigate(`/protocols/${v.template_id}`)
    })
  }

  return (
    <>
      <PageHead
        crumb="Protocols"
        title="Protocols"
        actions={
          canAuthor ? (
            <button className="btn primary" onClick={() => create()} disabled={busy}>
              New protocol
            </button>
          ) : null
        }
      />
      <div className="page wide">
        {error && <p className="error" role="alert">{error}</p>}
        {!canAuthor && reason && storage.role === 'master' && <p className="notice">{reason}</p>}
        {templates.length === 0 ? (
          <Empty title="No protocols yet">
            {storage.role === 'master'
              ? 'Click New protocol, then drag modules into it. Lock a version when it is ready to run; editing it afterwards makes a new version.'
              : `Protocols published from your ${COMPUTER} appear here, ready to run offline.`}
          </Empty>
        ) : (
          <div className="library">
            <FolderTree folders={folders} value={folder} onChange={setFolder} counts={(f) => filterTemplates(templates, { folder: f, tags: [], search: '' }).length} />
            <section className="section" aria-label="Protocol list">
              <div className="filters">
                <div className="filterbar">
                  <input className="input sm grow" type="search" placeholder="Search name, folder or tag" aria-label="Search protocols" value={search} onChange={(e) => setSearch(e.target.value)} />
                  <select className="input sm" aria-label="Show" value={state} onChange={(e) => setState(e.target.value as TemplateState)}>
                    <option value="all">All protocols</option>
                    <option value="ready">Ready to run</option>
                    <option value="draft">Has a draft</option>
                  </select>
                  <select className="input sm" aria-label="Sort protocols" value={sort} onChange={(e) => setSort(e.target.value as TemplateSort)}>
                    {TEMPLATE_SORTS.map((o) => (
                      <option key={o.id} value={o.id}>
                        Sort: {o.label}
                      </option>
                    ))}
                  </select>
                </div>
                {tagList.length > 0 && (
                  <div className="tagpicks" aria-label="Filter by tag">
                    {tagList.map((t) => (
                      <button key={t} type="button" className={`tagpick${tags.includes(t) ? ' on' : ''}`} aria-pressed={tags.includes(t)} onClick={() => setTags((s) => (s.includes(t) ? s.filter((x) => x !== t) : [...s, t]))}>
                        #{t}
                      </button>
                    ))}
                  </div>
                )}
              </div>
              <div className="rule-top">
                {shown.length === 0 && <div className="row muted">Nothing matches.</div>}
                {shown.length > 0 && (
                  <div className="row small muted">
                    {shown.length} of {templates.length} protocol{templates.length === 1 ? '' : 's'}
                  </div>
                )}
                {shown.map((t) => (
                  <TemplateRow key={t.templateId} t={t} mark={mark(t.templateId)} />
                ))}
              </div>
            </section>
          </div>
        )}
        {archived > 0 && (
          <p className="hint">
            {archived} protocol{archived === 1 ? ' is' : 's are'} in the archive: <Link to="/settings/archive">Settings → Archive</Link>.
          </p>
        )}
      </div>
    </>
  )
}

function TemplateRow({ t, mark }: { t: Template; mark: ReactNode }) {
  const v = t.latest
  return (
    <Link className="row link prow" to={`/protocols/${t.templateId}`}>
      <span className="grow">
        <span className="strong">
          {v.name}
          {mark}
        </span>
        <span className="muted small">
          {v.folder ? `${v.folder} · ` : ''}
          {v.modules.length} module{v.modules.length === 1 ? '' : 's'}
          {v.tags.length ? ` · ${v.tags.map((x) => `#${x}`).join(' ')}` : ''}
        </span>
      </span>
      <span className="types" aria-hidden="true">
        {[...new Set(v.modules.map((m) => m.type))].map((ty) => (
          <TypeMark key={ty} type={ty} />
        ))}
      </span>
      {t.draft ? <span className="tag idle">v{v.version_no} draft</span> : null}
      {t.runnable ? <span className="tag ok">v{t.runnable.version_no} locked</span> : null}
    </Link>
  )
}

// ------------------------------------------------------------------ one protocol

export function ProtocolPage() {
  const { templateId } = useParams()
  return (
    <Shared kind="protocol_versions" id={templateId}>
      <ProtocolView templateId={templateId} />
    </Shared>
  )
}

function ProtocolView({ templateId }: { templateId: string | undefined }) {
  const { storage } = useStorage()
  const other = useOther()
  const mine = useCanAuthorOwn().canAuthor
  const { canAuthor } = useCanAuthor()
  const templates = useTemplates()
  const [params, setParams] = useSearchParams()
  const { busy, error, run } = useAction()
  const navigate = useNavigate()
  const t = templates.find((x) => x.templateId === templateId)
  const folders = useMemo(() => allFolders(templates), [templates])

  if (!t)
    return (
      <>
        <PageHead crumb="Protocols" title="Protocol not found" />
        <div className="page">
          <Link to="/protocols" className="linkbtn">Back to protocols</Link>
        </div>
      </>
    )

  const wanted = Number(params.get('v'))
  const shown = t.versions.find((v) => v.version_no === wanted) ?? t.latest
  const editing = canAuthor && !shown.locked
  const pick = (v: ProtocolVersion) => setParams(v.id === t.latest.id ? {} : { v: String(v.version_no) }, { replace: true })

  const newVersion = () =>
    run(async () => {
      const d = nextDraft(t)
      await storage.save('protocol_versions', versionRow(d))
      setParams({}, { replace: true })
    })
  // A variant: a protocol of its own, starting as a copy of what is on screen.
  const duplicate = () =>
    run(async () => {
      const name = prompt('Name for the copy', `${shown.name} (copy)`)
      if (name === null) return
      const copy = duplicateProtocol(shown, name)
      await storage.save('protocol_versions', versionRow(copy))
      navigate(`/protocols/${copy.template_id}`)
    })

  // Archived, not deleted: it leaves the library and waits in Settings until
  // restored or deleted for good from there.
  const archive = (when: string | null) =>
    run(async () => {
      if (when && !confirm(`Move “${t.latest.name}” to the archive? It leaves the library and the protocol pickers, and waits in Settings → Archive until you restore it or delete it for good. Experiments and runs that use it are not affected.`)) return
      for (const v of archiveTemplate(t, when)) await storage.save('protocol_versions', versionRow(v))
      if (when) navigate('/protocols')
    })

  return (
    <>
      <PageHead
        crumb={`Protocols${shown.folder ? ` · ${shown.folder}` : ''}`}
        title={shown.name}
        actions={
          <span className="actions tight" style={{ paddingTop: 0 }}>
            <ExportButton make={() => protocolDoc(shown)} />
            <SheetButton make={() => sheetDoc(shown)} label="Print sheet" />
            {shown.locked && (
              <button
                className="btn dark"
                disabled={busy}
                onClick={() =>
                  void run(async () => {
                    const r = await startRun(storage, shown, null, canAuthor)
                    navigate(`/runs/${r.id}`)
                  })
                }
              >
                Run v{shown.version_no}
              </button>
            )}
            <ShareButton kind="protocol" id={t.templateId} title={shown.name} version={shown} />
            {mine && (
              <button className="btn" onClick={() => void duplicate()} disabled={busy}>
                Duplicate
              </button>
            )}
            {canAuthor && !other && !t.archived && (
              <button className="btn" onClick={() => void archive(new Date().toISOString())} disabled={busy}>
                Archive
              </button>
            )}
            {canAuthor && !t.draft && !t.archived && (
              <button className="btn primary" onClick={() => void newVersion()} disabled={busy}>
                Edit as v{t.latest.version_no + 1}
              </button>
            )}
          </span>
        }
      />
      <div className="vtabs" role="tablist" aria-label="Versions">
        {t.versions.map((v) => (
          <button key={v.id} role="tab" aria-selected={v.id === shown.id} className={v.id === shown.id ? 'on' : ''} onClick={() => pick(v)}>
            v{v.version_no}
            <span className={`tag ${v.locked ? 'ok' : 'idle'}`}>{v.locked ? 'Locked' : 'Draft'}</span>
          </button>
        ))}
      </div>
      <div className="page lab-share-strip">
        <LabShare kind="protocol_versions" id={t.templateId} />
        <SharedStrip kind="protocol" id={t.templateId} version={shown.id} />
      </div>
      {error && (
        <div className="page">
          <p className="error" role="alert">{error}</p>
        </div>
      )}
      {t.archived && (
        <div className="banner" role="status">
          <span>
            In the archive since {new Date(t.latest.archived_at!).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}. It is hidden from the library
            and the pickers.
          </span>
          {canAuthor && (
            <button className="btn primary" disabled={busy} onClick={() => void archive(null)}>
              Restore
            </button>
          )}
        </div>
      )}
      {editing && !t.archived ? (
        <Builder version={shown} folders={folders} onlyVersion={t.versions.length === 1} onDiscarded={() => t.versions.length === 1 && navigate('/protocols')} />
      ) : (
        <div className="page">
          {!shown.locked && <p className="notice">Draft. It can be run once it is locked on the {COMPUTER}.</p>}
          {canAuthor && shown.locked && t.draft && (
            <p className="notice">
              Locked. v{t.draft.version_no} is the open draft:{' '}
              <button className="linkbtn" onClick={() => pick(t.draft!)}>
                edit v{t.draft.version_no}
              </button>
            </p>
          )}
          <ProtocolReader v={shown} />
        </div>
      )}
    </>
  )
}

/**
 * A whole protocol version, read-only, with day markers as section breaks.
 *
 * `ctx` says where it is being read (V2.25.0): 'plan' in the library and
 * inside an experiment, so every element shows what it will do with the
 * numbers worked out. The timeline is only shown where there is room for it.
 */
export function ProtocolReader({ v, ctx = 'plan', timeline = true }: { v: ProtocolVersion; ctx?: ViewCtx; timeline?: boolean }) {
  if (v.modules.length === 0) return <Empty title="Empty protocol">No modules yet.</Empty>
  const section = dnaSectionOf(v.modules)
  let step = 0
  return (
    <>
    {timeline && <ProtocolTimeline modules={v.modules} name={v.name} />}
    <ProtocolModules.Provider value={v.modules}>
    {section && <ModuleView m={section} ctx={ctx} />}
    <ol className="reader" aria-label="Protocol steps">
      {stepGroups(v.modules).map((g) => {
        const first = g.modules[0]
        if (first.type === 'day')
          return (
            <li key={g.key} className="reader-day">
              <ModuleView m={first} ctx={ctx} />
            </li>
          )
        step++
        return (
          <li key={g.key} className="reader-step" aria-label={`Step ${step}: ${moduleSummary(first)}`}>
            <span className="num step-no">{step}</span>
            <div className="reader-mods">
              {g.modules.map((m) => (
                <div key={m.id} className="reader-mod">
                  <TypeMark type={m.type} />
                  <ModuleView m={m} ctx={ctx} />
                </div>
              ))}
            </div>
          </li>
        )
      })}
    </ol>
    </ProtocolModules.Provider>
    </>
  )
}
