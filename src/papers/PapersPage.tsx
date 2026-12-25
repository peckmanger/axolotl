import { useCallback, useEffect, useMemo, useRef, useState, type DragEvent, type MouseEvent, type ReactNode } from 'react'
import { useSearchParams } from 'react-router-dom'
import { cite, spansHtml, spansText, styleLabel } from '../domain/citationStyles'
import { toBibtex, toRis } from '../domain/citations'
import {
  ALL_PAPERS,
  allKeywords,
  filterPapers,
  findDuplicate,
  inFolder,
  isFiltering,
  joinFilters,
  newPaper,
  PAPER_COLUMNS,
  PAPER_STATUSES,
  PAPER_TYPES,
  RELEVANCES,
  shortName,
  sortPapers,
  UNFILED,
  type Paper,
  type PaperColumn,
  type PaperFilter,
  type PaperFolder,
  type PaperView,
} from '../domain/papers'
import { COMPUTER } from '../lib/platform'
import { useAction } from '../lib/useAction'
import { Empty, PageHead } from '../pages/Page'
import { NavIcon } from '../shell/NavIcons'
import { useRevealTab } from '../shell/tabs'
import type { Row } from '../storage/kinds'
import { useCanWrite, useStorage } from '../storage/StorageProvider'
import { AddPapers } from './AddPapers'
import { BulkBar, type PaperChange } from './BulkBar'
import { Dialog } from './Dialog'
import { Drop } from './Drop'
import { niceDay } from './format'
import { ImportLibrary } from './ImportLibrary'
import { PaperDetails } from './PaperDetails'
import { PaperEditor } from './PaperEditor'
import { ReaderIcon } from './ReaderIcon'
import { copyRich, download } from './share'
import { attachPdf, changePapers, indexText, isPdf, removeFolder, savePaper, useFolderTree, usePaperFolders, usePapers, usePaperSettings } from './usePapers'

// The paper library (V2.31.0): folders and tags on the left, the table in the
// middle, the paper you clicked on the right, each with its own scrolling
// (V2.36.0). Double-click opens the PDF in a tab of its own; ticking papers
// brings up what can be done to several at once.

const DRAG = 'application/x-axolotl-paper'
const label = <T extends string>(options: readonly { id: T; label: string }[], v: T | null) => options.find((o) => o.id === v)?.label ?? ''

/**
 * Where you were in the library. Only the open tab is on the page, so without
 * this a long list would start at the top again after every paper you read.
 */
const FRESH = { folder: ALL_PAPERS as string, keywords: [] as string[], viewId: 'all', q: '', top: 0 }
let was = FRESH
export const forgetLibraryPlaceForTests = () => {
  was = FRESH
}

export function PapersPage() {
  const { storage } = useStorage()
  if (storage.role === 'viewer')
    return (
      <>
        <PageHead crumb="Library" title="Papers" />
        <div className="page">
          <Empty title={`On the ${COMPUTER} only`}>Papers, their PDFs and your annotations stay in the lab book folder on your {COMPUTER}. Nothing of them is sent to the cloud, so they are not here.</Empty>
        </div>
      </>
    )
  return <Library />
}

function Library() {
  const { storage } = useStorage()
  const { canWrite, reason } = useCanWrite('papers')
  const papers = usePapers()
  const folders = usePaperFolders()
  const tree = useFolderTree()
  const [settings, change] = usePaperSettings()
  const { busy, error, setError, run } = useAction()
  const reveal = useRevealTab()
  const [params, setParams] = useSearchParams()

  const [folder, setFolder] = useState(was.folder)
  const [keywords, setKeywords] = useState<string[]>(was.keywords)
  const [viewId, setViewId] = useState(was.viewId)
  const [q, setQ] = useState(was.q)
  const [picked, setPicked] = useState<string | null>(() => params.get('paper'))
  const [adding, setAdding] = useState<File[] | null>(null)
  const [importing, setImporting] = useState(false)
  const [editing, setEditing] = useState<{ paper: Paper; isNew: boolean } | null>(null)
  const [naming, setNaming] = useState<{ folder: PaperFolder; isNew: boolean } | null>(null)
  const [ticked, setTicked] = useState<ReadonlySet<string>>(new Set())
  const [progress, setProgress] = useState<[number, number] | null>(null)
  const [done, setDone] = useState<{ text: string; back: Map<string, Partial<Paper>> } | null>(null)
  const [overRow, setOverRow] = useState<string | null>(null)
  const [overFolder, setOverFolder] = useState<string | null>(null)
  const [overPage, setOverPage] = useState(false)

  const list = useRef<HTMLDivElement>(null)
  useEffect(() => {
    was = { ...was, folder, keywords, viewId, q }
  }, [folder, keywords, viewId, q])

  // A paper found through Search arrives as ?paper=…
  const asked = params.get('paper')
  useEffect(() => {
    if (!asked) return
    setPicked(asked)
    setParams({}, { replace: true })
  }, [asked, setParams])

  // ---------------------------------------------------------------- what is shown

  const views = settings.views.filter((v) => v.shown)
  const view = views.find((v) => v.id === viewId) ?? settings.views.find((v) => v.id === 'all')!
  const filter: PaperFilter = useMemo(() => ({ folder, keywords, q }), [folder, keywords, q])

  // The words in the PDFs are read the first time you search, then kept.
  const [pdfText, setPdfText] = useState<Map<string, string>>(new Map())
  const [toRead, setToRead] = useState(0)
  const searching = q.trim().length > 2
  const withPdf = useMemo(() => papers.filter((p) => p.file), [papers])
  const textFor = withPdf.map((p) => p.file!.name).join()
  const latest = useRef(withPdf)
  latest.current = withPdf
  useEffect(() => {
    if (!searching) return
    let live = true
    void (async () => {
      const map = new Map<string, string>()
      let left = latest.current.length
      for (const p of latest.current) {
        const text = await indexText(storage, p)
        if (!live) return
        if (text) map.set(p.id, text)
        left--
        if (left % 5 === 0) {
          setPdfText(new Map(map))
          setToRead(left)
        }
      }
      setPdfText(map)
      setToRead(0)
    })()
    return () => {
      live = false
    }
  }, [searching, textFor, storage])

  const shown = useMemo(() => sortPapers(filterPapers(papers, [view.filter, filter], tree, pdfText), settings.sort), [papers, view, filter, tree, pdfText, settings.sort])
  const paper = papers.find((p) => p.id === picked) ?? null
  // Only what you can see counts as ticked: a filter must not leave papers
  // behind it that Delete would take along.
  const chosen = useMemo(() => shown.filter((p) => ticked.has(p.id)), [shown, ticked])
  // The PDF's icon has its own place in front, so it is never scrolled out of sight.
  const pdfIcon = settings.columns.some((c) => c.id === 'file' && c.shown)
  const columns = settings.columns.filter((c) => c.shown && c.id !== 'file').map((c) => PAPER_COLUMNS.find((x) => x.id === c.id)!)
  const tags = useMemo(() => allKeywords(papers.filter((p) => inFolder(p, folder, tree))), [papers, folder, tree])
  const everyTag = useMemo(() => allKeywords(papers), [papers])
  const [allTags, setAllTags] = useState(false)
  const tagList = allTags ? tags : tags.slice(0, 24)

  // ---------------------------------------------------------------- doing things

  const open = useCallback((p: Paper) => p.file && reveal(`/papers/${p.id}`, shortName(p)), [reveal])
  const remove = (p: Paper) => {
    if (!confirm(`Delete “${p.title || 'this paper'}”? It goes to Settings → Archive with its PDF and annotations, where you can put it back or delete it for good.`)) return
    void run(async () => {
      await savePaper(storage, { ...p, deleted_at: new Date().toISOString() })
      setPicked(null)
    })
  }
  // ---------------------------------------------------------------- several at once

  const lastTick = useRef<string | null>(null)
  /** Ticks a paper, or with Shift everything from the last one to here. */
  const tick = (id: string, range: boolean) => {
    const next = new Set(ticked)
    const [a, b] = [shown.findIndex((p) => p.id === lastTick.current), shown.findIndex((p) => p.id === id)]
    if (range && a >= 0) for (const p of shown.slice(Math.min(a, b), Math.max(a, b) + 1)) next.add(p.id)
    else if (!next.delete(id)) next.add(id)
    lastTick.current = id
    setTicked(next)
  }
  const tickAll = () => setTicked(new Set(chosen.length === shown.length ? [] : shown.map((p) => p.id)))
  // The whole table is drawn again for each number, so not for every paper.
  const told = useRef(0)
  const tell = (n: number, of: number) => {
    if (Date.now() - told.current < 300) return
    told.current = Date.now()
    setProgress([n, of])
  }
  const changeAll = (list: Paper[], text: string, what: PaperChange, after?: () => void) => {
    setDone(null)
    void run(async () => {
      const back = new Map<string, Partial<Paper>>()
      try {
        await changePapers(storage, list.map((p) => p.id), what, back, tell)
        after?.()
      } finally {
        setProgress(null)
        // Also when it stopped half way: what was done can still be undone.
        if (back.size) setDone({ text, back })
      }
    })
  }
  const removeAll = () => {
    if (chosen.length === 1) return remove(chosen[0])
    if (!confirm(`Delete ${chosen.length} papers? They go to Settings → Archive with their PDFs and annotations, where you can put them back or delete them for good.`)) return
    const now = new Date().toISOString()
    changeAll(
      chosen,
      `${chosen.length} papers deleted`,
      () => ({ deleted_at: now }),
      () => {
        setTicked(new Set())
        if (chosen.some((p) => p.id === picked)) setPicked(null)
      },
    )
  }
  const putBack = () => {
    if (!done) return
    const { back } = done
    setDone(null)
    void run(() => changePapers(storage, [...back.keys()], (p) => back.get(p.id) ?? null, new Map(), tell)).finally(() => setProgress(null))
  }

  const saveEdit = (p: Paper) => {
    const twin = findDuplicate(p, papers.filter((x) => x.id !== p.id))
    if (twin && editing?.isNew && !confirm(`“${twin.title}” is already in the library. Add this one as well?`)) return
    void run(async () => {
      await savePaper(storage, p)
      setEditing(null)
      setPicked(p.id)
    })
  }

  const dropOnRow = (e: DragEvent, p: Paper) => {
    setOverRow(null)
    const pdf = [...e.dataTransfer.files].find(isPdf)
    if (!pdf || e.dataTransfer.files.length > 1) return // several files are new papers: the page takes them
    e.preventDefault()
    e.stopPropagation()
    setOverPage(false)
    if (!canWrite) return setError(reason)
    if (p.file && !confirm(`“${p.title}” already has a PDF. Replace it with ${pdf.name}?`)) return
    setPicked(p.id)
    void run(() => attachPdf(storage, p, pdf))
  }
  const dropOnFolder = (e: DragEvent, id: string) => {
    setOverFolder(null)
    const ids = e.dataTransfer.getData(DRAG).split(' ')
    const moved = papers.filter((p) => ids.includes(p.id))
    if (!moved.length) return
    e.preventDefault()
    const some = moved.length === 1 ? '1 paper' : `${moved.length} papers`
    changeAll(
      moved,
      id === UNFILED ? `${some} taken out of all folders` : `${some} added to ${tree.find((n) => n.id === id)?.name ?? 'the folder'}`,
      (p) => (id === UNFILED ? (p.folders.length ? { folders: [] } : null) : p.folders.includes(id) ? null : { folders: [...p.folders, id] }),
    )
  }
  const hasFiles = (e: DragEvent) => e.dataTransfer.types.includes('Files')

  const sortBy = (id: PaperColumn) => change({ sort: { column: id, down: settings.sort.column === id ? !settings.sort.down : id === 'added' } })

  const deleteView = (v: PaperView) => {
    if (!confirm(`Delete the view “${v.name}”? No paper is deleted.`)) return
    change({ views: settings.views.filter((x) => x.id !== v.id) })
    if (viewId === v.id) setViewId('all')
  }

  const saveView = () => {
    const name = prompt('Name of the view')?.trim()
    if (!name) return
    const v = { id: crypto.randomUUID(), name, filter: joinFilters(view.filter, filter), shown: true }
    change({ views: [...settings.views, v] })
    setViewId(v.id)
    setFolder(ALL_PAPERS)
    setKeywords([])
    setQ('')
  }

  const today = new Date().toISOString().slice(0, 10)
  const references = (papers: Paper[]) => {
    const list = papers.slice().sort((a, b) => shortName(a).localeCompare(shortName(b))).map((p) => cite(p, settings.style))
    return { html: list.map((s) => `<p>${spansHtml(s)}</p>`).join(''), text: `${list.map(spansText).join('\n\n')}\n` }
  }

  const cell = (p: Paper, c: PaperColumn): ReactNode => {
    switch (c) {
      case 'status':
        return label(PAPER_STATUSES, p.status)
      case 'author':
        return <strong>{p.authors.length ? shortName(p) : (p.year ?? '')}</strong>
      case 'title':
        return p.title || 'Untitled paper'
      case 'keywords':
        return (
          <span className="pchips">
            {p.keywords.slice(0, 4).map((k) => (
              <span className="pchip" key={k}>
                {k}
              </span>
            ))}
            {p.keywords.length > 4 && <span className="muted">+{p.keywords.length - 4}</span>}
          </span>
        )
      case 'type':
        return label(PAPER_TYPES, p.type)
      case 'relevance':
        return p.relevance === 'high' ? <strong>High</strong> : label(RELEVANCES, p.relevance)
      case 'comments':
        return <span className="soft">{p.comments}</span>
      case 'file': // the icon in front of the row
        return null
      case 'journal':
        return p.journal_abbrev ?? p.journal
      case 'added':
        return <span className="num">{niceDay(p.added_at)}</span>
    }
  }

  const exportMenu = (list: Paper[], what: string) => (
    <Drop name="Export">
      {(close) => (
        <>
          <div className="plabel">{list.length === 1 ? `The paper ${what}` : `The ${list.length} papers ${what}`}</div>
          <button className="linkbtn" onClick={() => (download(`papers-${today}.bib`, toBibtex(list)), close())}>
            BibTeX file
          </button>
          <button className="linkbtn" onClick={() => (download(`papers-${today}.ris`, toRis(list)), close())}>
            RIS file, for EndNote or Zotero
          </button>
          <button
            className="linkbtn"
            onClick={() => {
              const r = references(list)
              void run(() => copyRich(r.html, r.text)).then(close)
            }}
          >
            Copy as a reference list ({styleLabel(settings.style)})
          </button>
        </>
      )}
    </Drop>
  )
  const clickRow = (e: MouseEvent, p: Paper) => {
    if (e.shiftKey || e.metaKey || e.ctrlKey) {
      window.getSelection()?.removeAllRanges() // Shift also selects the words in between
      tick(p.id, e.shiftKey)
    } else setPicked(p.id)
  }

  const folderItem = (id: string, name: string, depth: number, colour?: string, own?: PaperFolder) => (
    <div className={`pfolder${folder === id ? ' on' : ''}${overFolder === id ? ' over' : ''}`} key={id}>
      <button
        aria-pressed={folder === id}
        style={{ paddingLeft: 12 + depth * 16 }}
        onClick={() => setFolder(id)}
        onDragOver={(e) => {
          if (id === ALL_PAPERS || !e.dataTransfer.types.includes(DRAG)) return
          e.preventDefault()
          setOverFolder(id)
        }}
        onDragLeave={() => setOverFolder(null)}
        onDrop={(e) => dropOnFolder(e, id)}
      >
        <span className="pfolder-icon" style={colour ? { color: colour } : undefined}>
          <NavIcon name="projects" />
        </span>
        <span className="grow">{name}</span>
        <span className="num muted">{papers.filter((p) => inFolder(p, id, tree)).length}</span>
      </button>
      {own && canWrite && folder === id && (
        <button className="pfolder-edit" aria-label={`Change folder ${name}`} title="Rename, move or delete" onClick={() => setNaming({ folder: own, isNew: false })}>
          …
        </button>
      )}
    </div>
  )

  return (
    <>
      <PageHead
        crumb="Library"
        title="Papers"
        actions={
          <div className="actions tight phead-actions">
            <input className="input sm" type="search" aria-label="Search papers" placeholder="Title, author, tag, note, PDF text" value={q} onChange={(e) => setQ(e.target.value)} />
            {canWrite && (
              <>
                <button className="btn sm" onClick={() => setImporting(true)}>
                  Import library
                </button>
                <button className="btn sm primary" onClick={() => setAdding([])}>
                  Add papers
                </button>
              </>
            )}
          </div>
        }
      />
      <div
        className={`plib${overPage ? ' over' : ''}`}
        onDragOver={(e) => {
          if (!hasFiles(e) || !canWrite) return
          e.preventDefault()
          setOverPage(true)
        }}
        onDragLeave={(e) => !e.currentTarget.contains(e.relatedTarget as Node | null) && setOverPage(false)}
        onDrop={(e) => {
          setOverPage(false)
          if (!hasFiles(e) || !canWrite) return
          e.preventDefault()
          setAdding([...e.dataTransfer.files])
        }}
      >
        <aside className="pside" aria-label="Folders and tags">
          {folderItem(ALL_PAPERS, 'All papers', 0)}
          {tree.map((n) => folderItem(n.id, n.name, n.depth, n.colour, folders.find((f) => f.id === n.id)))}
          {folderItem(UNFILED, 'Unfiled', 0)}
          {canWrite && (
            <button className="pfolder-new" onClick={() => setNaming({ folder: { id: crypto.randomUUID(), name: '', parent_id: tree.some((n) => n.id === folder) ? folder : null }, isNew: true })}>
              + New folder
            </button>
          )}
          {tags.length > 0 && (
            <>
              <h2 className="plabel">Tags</h2>
              <div className="ptags">
                {tagList.map((k) => {
                  const on = keywords.includes(k)
                  return (
                    <button key={k} className={on ? 'on' : ''} aria-pressed={on} onClick={() => setKeywords(on ? keywords.filter((x) => x !== k) : [...keywords, k])}>
                      {k}
                    </button>
                  )
                })}
              </div>
              {tags.length > 24 && (
                <button className="linkbtn ptags-more" onClick={() => setAllTags(!allTags)}>
                  {allTags ? 'Fewer tags' : `All ${tags.length} tags`}
                </button>
              )}
            </>
          )}
        </aside>

        <section className="pmain" aria-label="Papers">
          {error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}
          {!canWrite && <p className="hint">{reason}</p>}
          {chosen.length > 0 ? (
            <BulkBar
              papers={chosen}
              shown={shown.length}
              known={everyTag}
              tree={tree}
              folder={tree.find((n) => n.id === folder) ?? null}
              canWrite={canWrite}
              busy={busy}
              exports={exportMenu(chosen, 'selected')}
              onAll={() => setTicked(new Set(shown.map((p) => p.id)))}
              onClear={() => setTicked(new Set())}
              onChange={(text, what) => changeAll(chosen, text, what)}
              onDelete={removeAll}
            />
          ) : (
            <div className="pbar">
              <div className="pviews" role="group" aria-label="Views">
                {views.map((v) => (
                  <span key={v.id} className={view.id === v.id ? 'pview on' : 'pview'}>
                    <button aria-pressed={view.id === v.id} onClick={() => setViewId(v.id)}>
                      {v.name}
                    </button>
                    {!v.builtIn && (
                      <button className="pview-x" aria-label={`Delete the view ${v.name}`} title="Delete this view" onClick={() => deleteView(v)}>
                        ×
                      </button>
                    )}
                  </span>
                ))}
              </div>
              <div className="actions tight">
                {isFiltering(filter) && (
                  <>
                    <button className="linkbtn" onClick={() => (setFolder(ALL_PAPERS), setKeywords([]), setQ(''))}>
                      Clear filter
                    </button>
                    <button className="linkbtn" onClick={saveView}>
                      Save as view
                    </button>
                  </>
                )}
                {shown.length > 0 && exportMenu(shown, 'shown')}
                <Drop name="Columns">
                  {() => (
                    <>
                      <div className="plabel">Show in the table</div>
                      {settings.columns.map((c) => (
                        <label className="checkline" key={c.id}>
                          <input
                            type="checkbox"
                            checked={c.shown}
                            disabled={c.id === 'title'}
                            onChange={(e) => change({ columns: settings.columns.map((x) => (x.id === c.id ? { ...x, shown: e.target.checked } : x)) })}
                          />
                          <span>{PAPER_COLUMNS.find((x) => x.id === c.id)!.label}</span>
                        </label>
                      ))}
                    </>
                  )}
                </Drop>
              </div>
            </div>
          )}
          {(progress || done) && (
            <p className="notice pdone" role="status">
              {progress ? (
                `${progress[0]} of ${progress[1]} papers…`
              ) : (
                <>
                  {done!.text}.{' '}
                  <button className="linkbtn" onClick={putBack}>
                    Undo
                  </button>
                  <button className="linkbtn" onClick={() => setDone(null)}>
                    Close
                  </button>
                </>
              )}
            </p>
          )}
          {searching && toRead > 0 && <p className="hint">Reading the PDFs for this search, {toRead} to go. They are read once.</p>}

          {papers.length === 0 ? (
            <Empty title="No papers yet">
              Add one by its DOI, its PubMed number, a citation pasted from anywhere or the PDF itself, or bring a whole library over from Zotero or EndNote. Everything stays in your lab book folder on this
              computer.
            </Empty>
          ) : shown.length === 0 ? (
            <Empty title="Nothing here">{keywords.length || q.trim() || view.id !== 'all' ? 'No paper matches this view and filter.' : 'Drag papers here from the table, or add new ones.'}</Empty>
          ) : (
            <>
              <div
                className="ptable-wrap"
                ref={(el) => {
                  if (el && list.current !== el) el.scrollTop = was.top
                  list.current = el
                }}
                onScroll={(e) => (was = { ...was, top: e.currentTarget.scrollTop })}
              >
                <table className="ptable" style={{ minWidth: 200 + 34 + (pdfIcon ? 34 : 0) + columns.reduce((n, c) => n + c.width, 0) }}>
                  <thead>
                    <tr>
                      <th scope="col" className="ptick">
                        <input
                          type="checkbox"
                          aria-label={chosen.length === shown.length ? 'Select none' : `Select all ${shown.length} papers shown`}
                          title="Select all"
                          checked={chosen.length === shown.length}
                          ref={(el) => {
                            if (el) el.indeterminate = chosen.length > 0 && chosen.length < shown.length
                          }}
                          onChange={tickAll}
                        />
                      </th>
                      {pdfIcon && (
                        <th scope="col" className="ppdf" aria-sort={settings.sort.column === 'file' ? (settings.sort.down ? 'descending' : 'ascending') : undefined}>
                          <button aria-label="PDF" title="Sort by whether there is a PDF" onClick={() => sortBy('file')}>
                            <ReaderIcon name="pdf" />
                          </button>
                        </th>
                      )}
                      {columns.map((c) => (
                        <th key={c.id} scope="col" style={c.width ? { width: c.width } : undefined} aria-sort={settings.sort.column === c.id ? (settings.sort.down ? 'descending' : 'ascending') : undefined}>
                          <button onClick={() => sortBy(c.id)}>
                            {c.label}
                            {settings.sort.column === c.id && <span aria-hidden="true">{settings.sort.down ? ' ↓' : ' ↑'}</span>}
                          </button>
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {shown.map((p) => (
                      <tr
                        key={p.id}
                        tabIndex={0}
                        aria-selected={p.id === picked}
                        className={`${p.id === picked ? 'on' : ''}${ticked.has(p.id) ? ' ticked' : ''}${overRow === p.id ? ' over' : ''}`}
                        draggable={canWrite}
                        onDragStart={(e) => {
                          // Dragging a ticked paper takes the others along.
                          e.dataTransfer.setData(DRAG, (ticked.has(p.id) ? chosen : [p]).map((x) => x.id).join(' '))
                          e.dataTransfer.effectAllowed = 'copy'
                        }}
                        onDragOver={(e) => {
                          if (!hasFiles(e)) return
                          e.preventDefault()
                          setOverRow(p.id)
                        }}
                        onDragLeave={() => setOverRow(null)}
                        onDrop={(e) => dropOnRow(e, p)}
                        onClick={(e) => clickRow(e, p)}
                        onDoubleClick={() => open(p)}
                        onKeyDown={(e) => {
                          if (e.target !== e.currentTarget) return
                          if (e.key === ' ') {
                            e.preventDefault()
                            return tick(p.id, e.shiftKey)
                          }
                          if ((e.metaKey || e.ctrlKey) && e.key === 'a') {
                            e.preventDefault()
                            return setTicked(new Set(shown.map((x) => x.id)))
                          }
                          if (e.key === 'Escape') return setTicked(new Set())
                          if (e.key === 'Enter') {
                            if (picked === p.id) open(p)
                            setPicked(p.id)
                          }
                          if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
                          e.preventDefault()
                          const next = e.key === 'ArrowDown' ? e.currentTarget.nextElementSibling : e.currentTarget.previousElementSibling
                          ;(next as HTMLElement | null)?.focus()
                          const to = shown[shown.indexOf(p) + (e.key === 'ArrowDown' ? 1 : -1)]
                          if (to) setPicked(to.id)
                        }}
                      >
                        <td className="ptick" onClick={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()}>
                          <label>
                            <input type="checkbox" aria-label={`Select ${p.title || 'this paper'}`} checked={ticked.has(p.id)} onChange={(e) => tick(p.id, (e.nativeEvent as unknown as MouseEvent).shiftKey)} />
                          </label>
                        </td>
                        {pdfIcon && (
                          <td className="ppdf">
                            {p.file && (
                              <button
                                aria-label={`Open the PDF of ${p.title || 'this paper'}`}
                                title="Open the PDF"
                                onClick={(e) => {
                                  e.stopPropagation()
                                  open(p)
                                }}
                              >
                                <ReaderIcon name="pdf" />
                              </button>
                            )}
                          </td>
                        )}
                        {columns.map((c) => (
                          <td key={c.id}>{cell(p, c.id)}</td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="hint pfoot">
                {shown.length === papers.length ? `${papers.length} ${papers.length === 1 ? 'paper' : 'papers'}.` : `${shown.length} of ${papers.length} papers.`} Double-click to open the PDF in a new tab. Drop a PDF on a row
                to attach it, or drag a row onto a folder. Tick papers, or Shift-click for a range, to change several at once.
              </p>
            </>
          )}
        </section>

        {paper && (
          <aside className="pright" aria-label="Paper details">
            <button className="iconbtn pright-x" aria-label="Close details" onClick={() => setPicked(null)}>
              ×
            </button>
            <div className="pright-body" key={paper.id}>
              <PaperDetails
                paper={paper}
                papers={papers}
                tree={tree}
                canWrite={canWrite}
                onOpen={() => open(paper)}
                onEdit={() => setEditing({ paper, isNew: false })}
                onDelete={() => remove(paper)}
              />
            </div>
          </aside>
        )}
      </div>

      {adding && (
        <AddPapers
          papers={papers}
          tree={tree}
          folder={tree.some((n) => n.id === folder) ? folder : UNFILED}
          files={adding}
          onClose={() => setAdding(null)}
          onOpen={(p) => {
            setPicked(p.id)
            setAdding(null)
          }}
          onByHand={() => {
            setAdding(null)
            setEditing({ paper: newPaper({}, { folders: tree.some((n) => n.id === folder) ? [folder] : [] }), isNew: true })
          }}
        />
      )}
      {importing && <ImportLibrary papers={papers} onClose={() => setImporting(false)} />}
      {editing && <PaperEditor key={editing.paper.id} paper={editing.paper} isNew={editing.isNew} busy={busy} onSave={saveEdit} onClose={() => setEditing(null)} />}
      {naming && (
        <FolderDialog
          folder={naming.folder}
          isNew={naming.isNew}
          busy={busy}
          places={tree.filter((n) => !(tree.find((x) => x.id === naming.folder.id)?.within ?? []).includes(n.id))}
          onClose={() => setNaming(null)}
          onSave={(f) =>
            void run(async () => {
              await storage.save('paper_folders', { ...f, deleted_at: null } as unknown as Row)
              setNaming(null)
              if (naming.isNew) setFolder(f.id)
            })
          }
          onDelete={() => {
            if (!confirm(`Delete the folder “${naming.folder.name}”? The papers in it stay in the library.`)) return
            void run(async () => {
              await removeFolder(storage, naming.folder, papers, folders)
              setNaming(null)
              setFolder(ALL_PAPERS)
            })
          }}
        />
      )}
    </>
  )
}

function FolderDialog({
  folder,
  isNew,
  busy,
  places,
  onSave,
  onDelete,
  onClose,
}: {
  folder: PaperFolder
  isNew: boolean
  busy: boolean
  places: { id: string; name: string; depth: number }[]
  onSave: (f: PaperFolder) => void
  onDelete: () => void
  onClose: () => void
}) {
  const [name, setName] = useState(folder.name)
  const [parent, setParent] = useState(folder.parent_id ?? '')
  return (
    <Dialog title={isNew ? 'New folder' : 'Folder'} onClose={onClose} narrow>
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault()
          if (name.trim()) onSave({ ...folder, name: name.trim(), parent_id: parent || null })
        }}
      >
        <div className="field">
          <label htmlFor="pf-name">Name</label>
          <input id="pf-name" className="input sm keepcase" autoFocus value={name} onChange={(e) => setName(e.target.value)} />
        </div>
        <div className="field">
          <label htmlFor="pf-in">Inside</label>
          <select id="pf-in" className="input sm" value={parent} onChange={(e) => setParent(e.target.value)}>
            <option value="">Nothing: at the top</option>
            {places.map((n) => (
              <option key={n.id} value={n.id}>
                {`${'\u00a0\u00a0'.repeat(n.depth)}${n.name}`}
              </option>
            ))}
          </select>
          <p className="hint">Your projects are here already. A folder can go inside one.</p>
        </div>
        <div className="actions tight">
          <button className="btn primary sm" type="submit" disabled={busy || !name.trim()}>
            Save
          </button>
          {!isNew && (
            <button className="btn sm quiet-danger" type="button" disabled={busy} onClick={onDelete}>
              Delete folder
            </button>
          )}
        </div>
      </form>
    </Dialog>
  )
}
