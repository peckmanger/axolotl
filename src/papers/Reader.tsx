import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { findIn, pageWords, type FindHit, type PageWords } from '../domain/paperFind'
import { around, isEmptyMark, MARK_TYPES, newMark, readingOrder, type PaperMark, type PaperMarkType } from '../domain/paperMarks'
import { paperPath, shortName, type Paper, type PaperLabel } from '../domain/papers'
import { COMPUTER } from '../lib/platform'
import { errorText, useAction } from '../lib/useAction'
import { Empty, PageHead } from '../pages/Page'
import { useCloseThisTab, useRevealTab, useTabTitle } from '../shell/tabs'
import { useCanWrite, useStorage } from '../storage/StorageProvider'
import { MarksPanel } from './MarksPanel'
import { PageView } from './PageView'
import { PaperDetails, PaperNotes } from './PaperDetails'
import { PaperEditor } from './PaperEditor'
import { closePdf, linkPlace, openPdf, type PDFDocumentProxy, type PdfLink, type PdfPlace } from './pdf'
import { ReaderIcon } from './ReaderIcon'
import { readSelection, steadySelection, type PageSelection } from './selection'
import { SendTo } from './SendTo'
import { copyQuote, download } from './share'
import { Thumb } from './Thumb'
import { useMarks, type Marks } from './useMarks'
import { savePaper, useFolderTree, usePapers, usePaperSettings } from './usePapers'

// Reading a paper (V2.31.0): the PDF in a tab of its own, with its pages down
// the left, the tools above it, and what you marked down the right.

/** CSS pixels to a PDF point at 100 %. */
const FULL_SIZE = 96 / 72
const STEPS = [0.5, 0.67, 0.75, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3, 4]
const [LEAST, MOST] = [0.3, 5]
const GAP = 18
const EDGE = 20

export function ReaderPage() {
  const { id = '' } = useParams()
  // A link in the PDF opens the paper again, at the place it points to.
  const [params] = useSearchParams()
  const target = useMemo(() => {
    const part = (name: string) => Math.min(1, Math.max(0, Number(params.get(name)) || 0))
    const page = Math.floor(Number(params.get('page')))
    return page >= 1 ? { page, down: part('down'), across: params.has('across') ? part('across') : null, caption: params.has('caption') } : null
  }, [params])
  const { storage } = useStorage()
  const papers = usePapers()
  const [looked, setLooked] = useState(false)
  useEffect(() => {
    let live = true
    void storage.cache.get('papers', id).then(() => live && setTimeout(() => live && setLooked(true), 50))
    return () => {
      live = false
    }
  }, [storage, id])
  const paper = papers.find((p) => p.id === id)
  if (storage.role === 'viewer' || (looked && !paper))
    return (
      <>
        <PageHead crumb="Library" title="Paper" />
        <div className="page">
          {storage.role === 'viewer' ? (
            <Empty title={`On the ${COMPUTER} only`}>Papers stay in the lab book folder on your {COMPUTER}.</Empty>
          ) : (
            <Empty title="Not in the library">
              This paper was deleted. It is in <Link to="/settings/archive">Settings → Archive</Link> unless you removed it for good.
            </Empty>
          )}
        </div>
      </>
    )
  if (!paper) return null
  return <Reader key={`${paper.id} ${params}`} paper={paper} papers={papers} target={target} />
}

type Opened = { state: 'opening' } | { state: 'open'; doc: PDFDocumentProxy; sizes: Size[]; start: Place | null } | { state: 'none' } | { state: 'missing' } | { state: 'bad'; why: string }
interface Size {
  w: number
  h: number
}
/** Where you were, for the next time. Kept in this browser. */
interface Place {
  page: number
  /** How far down that page the top of the window was, 0 to 1. */
  down: number
  zoom: number | null
}
const placeKey = (id: string) => `paper-place:${id}`

function useOpened(paper: Paper): [Opened, () => void] {
  const { storage, folder } = useStorage()
  const [opened, setOpened] = useState<Opened>({ state: 'opening' })
  const [again, setAgain] = useState(0)
  const path = paper.file ? paperPath(paper.file) : null
  const connected = folder.state === 'ready'
  useEffect(() => {
    if (!path) return setOpened({ state: 'none' })
    let live = true
    let doc: PDFDocumentProxy | null = null
    setOpened({ state: 'opening' })
    void (async () => {
      try {
        const blob = connected || storage.folder.ready ? await storage.folder.readBinary(path) : null
        if (!live) return
        if (!blob) return setOpened({ state: 'missing' })
        doc = await openPdf(blob)
        if (!live) return closePdf(doc)
        const first = (await doc.getPage(1)).getViewport({ scale: 1 })
        // Pages of other sizes are rare, but a whole book of them is asked in one go.
        const sizes = await Promise.all(
          Array.from({ length: doc.numPages }, async (_, i) => {
            if (i > 400) return { w: first.width, h: first.height }
            const v = (await doc!.getPage(i + 1)).getViewport({ scale: 1 })
            return { w: v.width, h: v.height }
          }),
        )
        const start = (await storage.cache.getMeta<Place>(placeKey(paper.id)).catch(() => null)) ?? null
        if (live) setOpened({ state: 'open', doc, sizes, start })
      } catch (e) {
        if (live) setOpened({ state: 'bad', why: errorText(e) })
      }
    })()
    return () => {
      live = false
      if (doc) closePdf(doc)
    }
  }, [path, storage, connected, again, paper.id])
  return [opened, () => setAgain((n) => n + 1)]
}

function Reader({ paper, papers, target }: { paper: Paper; papers: Paper[]; target: PdfPlace | null }) {
  const { storage } = useStorage()
  const { canWrite, reason } = useCanWrite('paper_marks')
  const [settings] = usePaperSettings()
  const tree = useFolderTree()
  const [opened, retry] = useOpened(paper)
  const marks = useMarks(paper.id)
  const { busy, error, run } = useAction()
  const close = useCloseThisTab()
  const reveal = useRevealTab()
  useTabTitle(target ? `${shortName(paper)}, page ${target.page}` : shortName(paper))

  const [tab, setTab] = useState<'details' | 'annotations' | 'notes'>(paper.file ? 'annotations' : 'details')
  const [only, setOnly] = useState<string | null>(null)
  const [selected, setSelected] = useState<string | null>(null)
  const [editing, setEditing] = useState(false)
  const [form, setForm] = useState(false)
  /** A link was clicked that the PDF gives no target for. */
  const [lost, setLost] = useState(false)
  const [sending, setSending] = useState<PaperMark | null>(null)
  const [sent, setSent] = useState<{ path: string; name: string } | null>(null)
  const [copied, setCopied] = useState<string | null>(null)
  const go = useRef<(m: PaperMark) => void>(() => undefined)
  // The first letter typed into a mark is a step to undo; the rest of the sentence belongs to it.
  const typing = useRef<string | null>(null)
  const now = useRef(marks.marks)
  now.current = marks.marks

  const select = useCallback(
    (id: string | null, edit = false) => {
      setSelected(id)
      setEditing(edit)
      typing.current = null
      // A text field left empty was a slip of the mouse.
      marks.change((list) => (list.some((m) => m.id !== id && isEmptyMark(m)) ? list.filter((m) => m.id === id || !isEmptyMark(m)) : list), true)
      if (id) setTab('annotations')
    },
    [marks.change],
  )
  const setText = useCallback(
    (id: string, text: string) => {
      // Putting down a comment and writing it is one step as well.
      const fresh = now.current.some((m) => m.id === id && isEmptyMark(m))
      marks.change((list) => list.map((m) => (m.id === id ? { ...m, text } : m)), fresh || typing.current === id)
      typing.current = id
    },
    [marks.change],
  )
  const relabel = useCallback((id: string, l: PaperLabel) => marks.change((list) => list.map((x) => (x.id === id ? { ...x, label: l.id, colour: l.colour } : x))), [marks.change])
  const drop = useCallback(
    (id: string) => {
      marks.change((list) => list.filter((m) => m.id !== id))
      setSelected(null)
      setEditing(false)
    },
    [marks.change],
  )

  const nameOf = (m: PaperMark) => settings.labels.find((l) => l.id === m.label)?.name
  const saveAnnotated = () =>
    run(async () => {
      const blob = await storage.folder.readBinary(paperPath(paper.file!))
      if (!blob) throw new Error('The PDF is not in the folder any more.')
      const { annotatedCopy } = await import('./annotatedCopy')
      const bytes = await annotatedCopy(await blob.arrayBuffer(), readingOrder(marks.marks.filter((m) => !isEmptyMark(m))), nameOf)
      download(`${shortName(paper)} with annotations.pdf`, new Blob([bytes], { type: 'application/pdf' }))
    })
  const copy = (m: PaperMark) =>
    void run(() => copyQuote(paper, m, settings.style)).then(() => {
      setCopied(m.id)
      setTimeout(() => setCopied(null), 2000)
    })
  const remove = () => {
    if (!confirm(`Delete “${paper.title || 'this paper'}”? It goes to Settings → Archive with its PDF and annotations.`)) return
    void run(async () => {
      await marks.flush()
      await savePaper(storage, { ...paper, deleted_at: new Date().toISOString() })
      close()
    })
  }
  const problem = error ?? marks.error

  const side = (
    <aside className="reader-panel" aria-label="About this paper">
      <div className="reader-tabs" role="tablist" aria-label="About this paper">
        {(['details', 'annotations', 'notes'] as const).map((t) => (
          <button key={t} role="tab" aria-selected={tab === t} onClick={() => setTab(t)}>
            {t[0].toUpperCase() + t.slice(1)}
          </button>
        ))}
      </div>
      {problem && (
        <p className="error" role="alert">
          {problem}
        </p>
      )}
      {sent && (
        <p className="notice" role="status">
          Sent to{' '}
          <button className="linkbtn" onClick={() => reveal(sent.path, sent.name)}>
            {sent.name}
          </button>
        </p>
      )}
      {!canWrite && reason && <p className="hint">{reason}</p>}
      {tab === 'details' && <PaperDetails bare paper={paper} papers={papers} tree={tree} canWrite={canWrite} onEdit={() => setForm(true)} onDelete={remove} />}
      {tab === 'notes' && (canWrite ? <PaperNotes paper={paper} /> : <p>{paper.notes ?? 'No notes.'}</p>)}
      {tab === 'annotations' && (
        <>
          <MarksPanel
            marks={marks.marks.filter((m) => !isEmptyMark(m) || m.id === selected)}
            labels={settings.labels}
            only={only}
            onOnly={setOnly}
            selected={selected}
            canWrite={canWrite}
            onPick={(m) => {
              select(m.id)
              go.current(m)
            }}
            onLabel={(m, l) => relabel(m.id, l)}
            onText={setText}
            onDelete={drop}
            onSend={(m) => (setSent(null), setSending(m))}
            onCopy={copy}
            copied={copied}
          />
          {marks.marks.length > 0 && paper.file && (
            <button className="btn sm block" disabled={busy} onClick={() => void saveAnnotated()}>
              {busy ? 'Working…' : 'Save a copy with annotations'}
            </button>
          )}
        </>
      )}
    </aside>
  )

  return (
    <div className="preader">
      {lost && (
        <p className="rlost" role="alert">
          This link has no target in the PDF. That is how the publisher made it.
        </p>
      )}
      {opened.state === 'open' ? (
        <Desk
          key={paper.file!.name}
          paperId={paper.id}
          opened={opened}
          target={target}
          marks={marks}
          canWrite={canWrite && marks.ready}
          selected={selected}
          editing={editing}
          side={side}
          onSelect={select}
          onText={setText}
          onLabel={relabel}
          onDelete={drop}
          onCopy={(quote) => void run(() => copyQuote(paper, quote, settings.style))}
          onLink={(doc, l, words) => {
            if ('url' in l.to) return void window.open(l.to.url, '_blank', 'noopener,noreferrer')
            const { dest } = l.to
            void run(async () => {
              const to = await linkPlace(doc, dest, words).catch(() => null)
              if (!to) {
                setLost(true)
                setTimeout(() => setLost(false), 5000)
                return
              }
              // What you just marked is on the page in the new tab as well.
              await marks.flush()
              reveal(`/papers/${paper.id}?page=${to.page}&down=${to.down.toFixed(3)}${to.across === null ? '' : `&across=${to.across.toFixed(3)}`}${to.caption ? '&caption=1' : ''}`, `${shortName(paper)}, page ${to.page}`)
            })
          }}
          go={go}
        />
      ) : (
        <>
          <div className="reader-bar" role="toolbar" aria-label="Reader tools">
            <LibraryLink />
          </div>
          <div className="reader-body">
            <div className="reader-msg">
              {opened.state === 'opening' ? (
                <p role="status">Opening the PDF…</p>
              ) : (
                <div>
                  <h2 className="h2">{opened.state === 'none' ? 'No PDF yet' : opened.state === 'missing' ? 'The PDF is not here' : 'This PDF cannot be opened'}</h2>
                  <p>
                    {opened.state === 'none'
                      ? 'Attach one from Details, on the right.'
                      : opened.state === 'bad'
                        ? opened.why
                        : storage.folder.ready
                          ? 'It is not in papers/files in your lab book folder. If the folder is in iCloud or OneDrive, it may still be downloading.'
                          : 'Your lab book folder is not connected. Connect it in Settings → Storage.'}
                  </p>
                  {opened.state !== 'none' && (
                    <button className="btn" onClick={retry}>
                      Try again
                    </button>
                  )}
                </div>
              )}
            </div>
            {side}
          </div>
        </>
      )}
      {form && (
        <PaperEditor
          paper={paper}
          isNew={false}
          busy={busy}
          onSave={(p) =>
            void run(async () => {
              await savePaper(storage, p)
              setForm(false)
            })
          }
          onClose={() => setForm(false)}
        />
      )}
      {sending && (
        <SendTo
          paper={paper}
          mark={sending}
          onClose={() => setSending(null)}
          onSent={(w) => {
            setSent(w)
            setSending(null)
          }}
        />
      )}
    </div>
  )
}

const LibraryLink = () => (
  <Link className="rtool" to="/papers" title="Back to the library">
    <ReaderIcon name="back" />
    <span className="word">Library</span>
  </Link>
)

const typingIn = (t: EventTarget | null) => t instanceof Element && !!t.closest('input, textarea, select, [contenteditable="true"]')

/** The words of every page and how far down each piece of them is, read the first time something is looked for. */
interface Words {
  pages: PageWords[]
  down: number[][]
}
async function readWords(doc: PDFDocumentProxy, live: () => boolean): Promise<Words> {
  const out: Words = { pages: [], down: [] }
  for (let n = 1; n <= doc.numPages && live(); n++) {
    const page = await doc.getPage(n)
    const view = page.getViewport({ scale: 1 })
    const { items } = await page.getTextContent()
    const pieces = items.filter((i): i is Extract<typeof i, { str: string }> => 'str' in i)
    out.pages.push(pageWords(pieces))
    out.down.push(pieces.map((i) => (view.convertToViewportPoint(i.transform[4] as number, i.transform[5] as number)[1] as number) / view.height))
  }
  return out
}

function Desk({
  paperId,
  opened: { doc, sizes, start: left },
  target,
  marks: { marks, change, undo, redo },
  canWrite,
  selected,
  editing,
  side,
  onSelect,
  onText,
  onLabel,
  onDelete,
  onCopy,
  onLink,
  go,
}: {
  paperId: string
  opened: Extract<Opened, { state: 'open' }>
  /** Where a link led to. This tab is for looking that up, so it does not count as the place you left off. */
  target: PdfPlace | null
  marks: Marks
  canWrite: boolean
  selected: string | null
  editing: boolean
  side: ReactNode
  onSelect: (id: string | null, edit?: boolean) => void
  onText: (id: string, text: string) => void
  onLabel: (id: string, l: PaperLabel) => void
  onDelete: (id: string) => void
  onCopy: (quote: PaperMark) => void
  onLink: (doc: PDFDocumentProxy, l: PdfLink, words: string) => void
  /** Filled in here: brings a mark into view, for the list on the right. */
  go: RefObject<(m: PaperMark) => void>
}) {
  const { storage } = useStorage()
  const [settings] = usePaperSettings()
  const start = target ? { page: Math.min(target.page, doc.numPages), down: target.down, zoom: left?.zoom ?? null } : left
  const scroller = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(0)
  /** null fits the page to the width of the window. */
  const [zoom, setZoom] = useState<number | null>(start?.zoom ?? null)
  const [tool, setTool] = useState<PaperMarkType | null>(null)
  const [labelId, setLabelId] = useState(settings.labels[0].id)
  const [pages, setPages] = useState(true)
  const [panel, setPanel] = useState(true)
  const [sheet, setSheet] = useState(false)
  const [near, setNear] = useState<[number, number]>([1, 2])
  const [page, setPage] = useState(Math.min(start?.page ?? 1, doc.numPages))
  const label = settings.labels.find((l) => l.id === labelId) ?? settings.labels[0]

  // ---------------------------------------------------------------- size and place

  const widest = useMemo(() => Math.max(...sizes.map((s) => s.w)), [sizes])
  const fitted = width ? Math.min(2.4 * FULL_SIZE, Math.max(LEAST * FULL_SIZE, (width - 2 * EDGE) / widest)) : FULL_SIZE
  const scale = zoom === null ? fitted : zoom * FULL_SIZE
  const tops = useMemo(() => {
    let y = EDGE
    return sizes.map((s) => {
      const top = y
      y += Math.round(s.h * scale) + GAP
      return top
    })
  }, [sizes, scale])
  const heightOf = useCallback((n: number) => Math.round(sizes[n - 1].h * scale), [sizes, scale])

  /** What is where: page `page`, `down` of the way, is `y` pixels under the top of the window. */
  // A caption comes under its figure, so it goes low in the window and the figure is seen.
  const spot = useRef({ page: Math.min(start?.page ?? 1, doc.numPages), down: start?.down ?? 0, y: target?.caption ? window.innerHeight * 0.55 : target ? 70 : start ? 0 : EDGE })
  const across = useRef(0.5)
  const spotAt = useCallback(
    (y: number) => {
      const at = (scroller.current?.scrollTop ?? 0) + y
      let n = tops.findIndex((_, i) => i + 1 === tops.length || tops[i + 1] > at) + 1
      n = Math.max(1, n)
      return { page: n, down: (at - tops[n - 1]) / heightOf(n), y }
    },
    [tops, heightOf],
  )
  const look = useCallback(() => {
    const el = scroller.current
    if (!el) return
    const [from, to] = [spotAt(-el.clientHeight).page, spotAt(2 * el.clientHeight).page]
    setNear((was) => (was[0] === from && was[1] === to ? was : [from, to]))
    setPage(spotAt(el.clientHeight * 0.4).page)
  }, [spotAt])
  const jump = useCallback(
    (n: number, down = 0, y = GAP) => {
      const el = scroller.current
      if (!el) return
      el.scrollTop = tops[n - 1] + down * heightOf(n) - y
      spot.current = spotAt(0)
      look()
    },
    [tops, heightOf, spotAt, look],
  )

  useEffect(() => {
    const el = scroller.current
    if (!el || typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(() => setWidth(el.clientWidth))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  // Another size, the same words under your eyes.
  useLayoutEffect(() => {
    const el = scroller.current
    if (!el) return
    const { page: n, down, y } = spot.current
    el.scrollTop = tops[n - 1] + down * heightOf(n) - y
    el.scrollLeft = across.current * el.scrollWidth - el.clientWidth / 2
    look()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scale])

  const place = useRef<Place | null>(null)
  const saving = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const remember = useCallback(() => {
    if (place.current) void storage.cache.setMeta(placeKey(paperId), place.current).catch(() => undefined)
    place.current = null
  }, [storage, paperId])
  const note = useCallback(() => {
    if (target) return
    place.current = { page: spot.current.page, down: spot.current.down, zoom }
    clearTimeout(saving.current)
    saving.current = setTimeout(remember, 600)
  }, [remember, zoom, target])
  useEffect(
    () => () => {
      clearTimeout(saving.current)
      remember()
    },
    [remember],
  )
  const onScroll = () => {
    const el = scroller.current!
    spot.current = spotAt(0)
    across.current = (el.scrollLeft + el.clientWidth / 2) / (el.scrollWidth || 1)
    look()
    note()
  }

  const zoomTo = useCallback(
    (z: number | null, y?: number) => {
      spot.current = spotAt(y ?? (scroller.current?.clientHeight ?? 0) / 2)
      setZoom(z === null ? null : Math.min(MOST, Math.max(LEAST, z)))
    },
    [spotAt],
  )
  const percent = scale / FULL_SIZE
  const step = (by: 1 | -1) => zoomTo((by > 0 ? STEPS.find((s) => s > percent + 0.01) : STEPS.findLast((s) => s < percent - 0.01)) ?? (by > 0 ? MOST : LEAST))
  useEffect(() => {
    const el = scroller.current!
    // A pinch on a trackpad arrives as a wheel with Ctrl held.
    const wheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return
      e.preventDefault()
      const by = Math.exp(-Math.max(-60, Math.min(60, e.deltaY)) * 0.006)
      zoomTo(percent * by, e.clientY - el.getBoundingClientRect().top)
    }
    el.addEventListener('wheel', wheel, { passive: false })
    return () => el.removeEventListener('wheel', wheel)
  }, [zoomTo, percent])

  // ---------------------------------------------------------------- marks

  // One function for as long as the paper is open, so the pages are not drawn again for it.
  const linkTo = useRef(onLink)
  linkTo.current = onLink
  const follow = useCallback((l: PdfLink, words: string) => linkTo.current(doc, l, words), [doc])

  const byPage = useMemo(() => marks.reduce((map, m) => map.set(m.page, [...(map.get(m.page) ?? []), m]), new Map<number, PaperMark[]>()), [marks])
  const add = useCallback(
    (m: PaperMark) => {
      change((list) => [...list, m])
      onSelect(m.id, ['text', 'callout', 'comment'].includes(m.type))
      if (m.type !== 'draw' && m.type !== 'highlight') setTool(null)
    },
    [change, onSelect],
  )
  const edit = useCallback((m: PaperMark, quiet?: boolean) => change((list) => list.map((x) => (x.id === m.id ? m : x)), quiet), [change])

  const [picked, setPicked] = useState<{ parts: PageSelection[]; x: number; y: number } | null>(null)
  const highlight = useCallback(
    (parts: PageSelection[], l: PaperLabel) => {
      const made = parts.map((s) => newMark('highlight', s.page, around(s.rects), l, { rects: s.rects, quote: s.quote }))
      window.getSelection()?.removeAllRanges()
      setPicked(null)
      if (!made.length) return
      change((list) => [...list, ...made])
      onSelect(made[0].id)
    },
    [change, onSelect],
  )
  useEffect(() => steadySelection(scroller.current!), [])
  useEffect(() => {
    const el = scroller.current!
    const up = (e: PointerEvent) => {
      if (e.button !== 0 || (e.target as Element).closest?.('.rpop, .rmarks')) return
      // The browser settles the selection after the button is up.
      setTimeout(() => {
        const parts = readSelection(el)
        if (!parts.length) return setPicked(null)
        if (tool === 'highlight' && canWrite) return highlight(parts, label)
        const last = parts.at(-1)!
        const line = last.rects.at(-1)!
        const sheet = el.querySelector<HTMLElement>(`[data-page="${last.page}"]`)!
        const x = sheet.offsetLeft + (line.x + line.w / 2) * sheet.offsetWidth
        setPicked({ parts, x: Math.max(175, x), y: sheet.offsetTop + (line.y + line.h) * sheet.offsetHeight + 8 })
      })
    }
    const gone = () => window.getSelection()?.isCollapsed && setPicked(null)
    el.addEventListener('pointerup', up)
    document.addEventListener('selectionchange', gone)
    return () => {
      el.removeEventListener('pointerup', up)
      document.removeEventListener('selectionchange', gone)
    }
  }, [tool, label, canWrite, highlight])

  useEffect(() => {
    go.current = (m) => {
      setSheet(false)
      jump(m.page, m.y, (scroller.current?.clientHeight ?? 300) * 0.3)
    }
  }, [go, jump])

  // ---------------------------------------------------------------- find

  const finder = useRef<HTMLInputElement>(null)
  const [q, setQ] = useState('')
  const words = useRef<Promise<Words> | null>(null)
  const [found, setFound] = useState<{ q: string; hits: { page: number; hit: FindHit; down: number; nth: number }[] } | null>(null)
  const [at, setAt] = useState(0)
  const toHit = useRef<(h: { page: number; down: number }) => void>(() => undefined)
  toHit.current = (h) => jump(h.page, h.down, (scroller.current?.clientHeight ?? 300) * 0.35)
  const alive = useRef(true)
  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
    }
  }, [])
  const here = useRef(page)
  here.current = page
  useEffect(() => {
    if (q.trim().length < 2) return setFound(null)
    let live = true
    const t = setTimeout(async () => {
      words.current ??= readWords(doc, () => alive.current)
      const w = await words.current.catch(() => null)
      if (!live || !w) return
      const hits = w.pages.flatMap((p, i) => findIn(p, q).map((hit, nth) => ({ page: i + 1, hit, down: w.down[i][hit[0].item] ?? 0, nth })))
      const first = Math.max(0, hits.findIndex((h) => h.page >= here.current))
      setFound({ q, hits })
      setAt(first)
      if (hits.length) toHit.current(hits[first])
    }, 200)
    return () => {
      live = false
      clearTimeout(t)
    }
  }, [q, doc])
  const hitsOn = useMemo(() => {
    const map = new Map<number, FindHit[]>()
    for (const h of found?.hits ?? []) map.set(h.page, [...(map.get(h.page) ?? []), h.hit])
    return map
  }, [found])
  const nextHit = (by: 1 | -1) => {
    if (!found?.hits.length) return
    const to = (at + by + found.hits.length) % found.hits.length
    setAt(to)
    toHit.current(found.hits[to])
  }
  const nowHit = found?.hits[at]

  // ---------------------------------------------------------------- keys

  const keys = useRef<(e: KeyboardEvent) => void>(() => undefined)
  keys.current = (e) => {
    if (document.querySelector('.modal, .sidepanel')) return
    const cmd = e.metaKey || e.ctrlKey
    const does = (fn: () => void) => {
      e.preventDefault()
      fn()
    }
    if (cmd && e.key === 'f') return does(() => (setSheet(false), finder.current?.focus(), finder.current?.select()))
    if (cmd && (e.key === '+' || e.key === '=')) return does(() => step(1))
    if (cmd && e.key === '-') return does(() => step(-1))
    if (cmd && e.key === '0') return does(() => zoomTo(1))
    if (typingIn(e.target)) return
    if (cmd && e.key.toLowerCase() === 'z' && canWrite) return does(e.shiftKey ? redo : undo)
    if ((e.key === 'Delete' || e.key === 'Backspace') && selected && canWrite) return does(() => onDelete(selected))
    if (e.key === 'Escape') {
      if (sheet) setSheet(false)
      else if (tool) setTool(null)
      else onSelect(null)
    }
  }
  useEffect(() => {
    const on = (e: KeyboardEvent) => keys.current(e)
    window.addEventListener('keydown', on)
    return () => window.removeEventListener('keydown', on)
  }, [])

  const [typedPage, setTypedPage] = useState<string | null>(null)
  const toPage = () => {
    const n = Math.round(Number(typedPage))
    if (typedPage && n >= 1) jump(Math.min(n, doc.numPages))
    setTypedPage(null)
  }
  const open = useCallback(
    (n: number) => {
      setSheet(false)
      jump(n)
    },
    [jump],
  )
  const thumbs = (size: number) =>
    sizes.map((s, i) => <Thumb key={i} doc={doc} n={i + 1} width={size} ratio={s.h / s.w} marks={byPage.get(i + 1)} on={page === i + 1} onPick={open} />)

  return (
    <>
      <div className="reader-bar" role="toolbar" aria-label="Reader tools">
        <LibraryLink />
        <span className="sep" />
        <button className={`rtool${pages ? ' on' : ''}`} aria-pressed={pages} aria-label="Pages" title="Pages down the side" onClick={() => setPages(!pages)}>
          <ReaderIcon name="pages" />
          <span className="word">Pages</span>
        </button>
        <button className={`rtool${sheet ? ' on' : ''}`} aria-pressed={sheet} aria-label="Contact sheet" title="All pages at once" onClick={() => setSheet(!sheet)}>
          <ReaderIcon name="sheet" />
          <span className="word">Contact sheet</span>
        </button>
        <label className="reader-page">
          <input
            className="input sm"
            aria-label="Page"
            inputMode="numeric"
            value={typedPage ?? page}
            onFocus={(e) => e.target.select()}
            onChange={(e) => setTypedPage(e.target.value)}
            onBlur={toPage}
            onKeyDown={(e) => e.key === 'Enter' && toPage()}
          />
          of {doc.numPages}
        </label>
        <span className="sep" />
        <button className="rtool" aria-label="Zoom out" onClick={() => step(-1)}>
          −
        </button>
        <span className="reader-zoom num" aria-live="polite">
          {Math.round(percent * 100)} %
        </span>
        <button className="rtool" aria-label="Zoom in" onClick={() => step(1)}>
          +
        </button>
        <button className={`rtool${zoom === null ? ' on' : ''}`} aria-pressed={zoom === null} onClick={() => zoomTo(null)}>
          Fit width
        </button>
        {canWrite && (
          <>
            <span className="sep" />
            {MARK_TYPES.map((t) => (
              <button
                key={t.id}
                className={`rtool${tool === t.id ? ' on' : ''}`}
                aria-pressed={tool === t.id}
                aria-label={t.label}
                title={`${t.label}: ${t.hint}`}
                onClick={() => {
                  setSheet(false)
                  setTool(tool === t.id ? null : t.id)
                  onSelect(null)
                }}
              >
                <ReaderIcon name={t.id} />
                <span className="word">{t.label}</span>
              </button>
            ))}
            <span className="sep" />
            <div className="swatchrow" role="group" aria-label="Label">
              {settings.labels.map((l) => (
                <button
                  key={l.id}
                  className={label.id === l.id ? 'on' : ''}
                  style={{ background: l.colour }}
                  aria-label={l.name}
                  aria-pressed={label.id === l.id}
                  title={l.name}
                  onClick={() => {
                    setLabelId(l.id)
                    if (selected) onLabel(selected, l)
                  }}
                />
              ))}
            </div>
            <span className="reader-label">{label.name}</span>
          </>
        )}
        <div className="reader-find" role="search">
          <input
            ref={finder}
            className="input sm"
            type="search"
            aria-label="Find in this paper"
            placeholder="Find in this paper"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') nextHit(e.shiftKey ? -1 : 1)
              if (e.key === 'Escape') (setQ(''), scroller.current?.focus({ preventScroll: true }))
            }}
          />
          {found && (
            <>
              <span className="num" role="status">
                {found.hits.length ? `${at + 1}/${found.hits.length}` : 'None'}
              </span>
              <button className="rtool" aria-label="Previous match" disabled={!found.hits.length} onClick={() => nextHit(-1)}>
                ↑
              </button>
              <button className="rtool" aria-label="Next match" disabled={!found.hits.length} onClick={() => nextHit(1)}>
                ↓
              </button>
            </>
          )}
        </div>
        <button className={`rtool${panel ? ' on' : ''}`} aria-pressed={panel} aria-label="Side panel" title="Details, annotations and notes" onClick={() => setPanel(!panel)}>
          <ReaderIcon name="panel" />
        </button>
      </div>

      <div className="reader-body">
        {pages && !sheet && (
          <nav className="reader-thumbs" aria-label="Pages">
            {thumbs(96)}
          </nav>
        )}
        <div className="reader-stage">
          <div className="reader-scroll" ref={scroller} tabIndex={0} aria-label="The paper" onScroll={onScroll} inert={sheet}>
            <div className="reader-pages">
              {sizes.map((s, i) => {
                const n = i + 1
                const w = Math.round(s.w * scale)
                if (n < near[0] || n > near[1]) return <div key={n} style={{ width: w, height: heightOf(n), background: '#fff', flex: 'none' }} />
                return (
                  <PageView
                    key={n}
                    doc={doc}
                    n={n}
                    width={w}
                    height={heightOf(n)}
                    scale={scale}
                    marks={byPage.get(n) ?? NONE}
                    tool={tool}
                    label={label}
                    selected={selected}
                    editing={editing ? selected : null}
                    canWrite={canWrite}
                    hits={hitsOn.get(n) ?? null}
                    hitNow={nowHit?.page === n ? nowHit.nth : -1}
                    linked={settings.links}
                    onLink={follow}
                    onSelect={onSelect}
                    onAdd={add}
                    onChange={edit}
                    onText={onText}
                  />
                )
              })}
              {target && start && (
                <span
                  className="rarrive"
                  aria-hidden="true"
                  style={{
                    top: tops[start.page - 1] + start.down * heightOf(start.page),
                    left: `calc(50% + ${((target.across ?? 0) - 0.5) * sizes[start.page - 1].w * scale - 12}px)`,
                    width: sizes[start.page - 1].w * scale * (target.across === null ? 1 : Math.min(0.42, 1 - target.across)),
                  }}
                />
              )}
              {picked && (
                <div className="rpop" style={{ left: picked.x, top: picked.y }} role="group" aria-label="The words you selected" onPointerDown={(e) => e.preventDefault()} onMouseDown={(e) => e.preventDefault()}>
                  {canWrite && (
                    <div className="swatchrow">
                      {settings.labels.map((l) => (
                        <button key={l.id} style={{ background: l.colour }} aria-label={`Highlight as ${l.name}`} title={l.name} onClick={() => highlight(picked.parts, l)} />
                      ))}
                    </div>
                  )}
                  <button
                    className="linkbtn"
                    onClick={() => {
                      const s = picked.parts[0]
                      onCopy(newMark('highlight', s.page, around(s.rects), null, { quote: picked.parts.map((p) => p.quote).join(' ') }))
                      setPicked(null)
                    }}
                  >
                    Copy with citation
                  </button>
                </div>
              )}
            </div>
          </div>
          {sheet && (
            <section className="psheet" aria-label="Contact sheet">
              {thumbs(160)}
            </section>
          )}
        </div>
        {panel && side}
      </div>
    </>
  )
}

const NONE: PaperMark[] = []
