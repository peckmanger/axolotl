import { useCallback, useEffect, useRef, useState } from 'react'
import { guessFromText, readCitations } from '../domain/citations'
import { citeLine, emptyMeta, findDuplicate, newPaper, parseKeywords, titleKey, type FolderNode, type Paper, type PaperMeta } from '../domain/papers'
import { useAction } from '../lib/useAction'
import { useStorage } from '../storage/StorageProvider'
import { Dialog } from './Dialog'
import { lookUp } from './lookup'
import { attachPdf, checkPdf, isPdf, savePaper, usePaperSettings } from './usePapers'

// Add papers: one box that takes anything (V2.31.0). Text is read as you
// type, files as you drop them, and each becomes a line that says what was
// found. Nothing is added until you press the button.

interface Item {
  id: string
  /** What it came from: the text as pasted, or the file's name. */
  from: string
  /** Typed or pasted text can be taken back out again; a dropped file stays. */
  typed: boolean
  state: 'working' | 'ready' | 'check' | 'failed'
  /** What it could be, the likeliest first. `at` is the one shown. */
  options: PaperMeta[]
  at: number
  note: string
  pdf?: File
}

const CITATION_FILE = /\.(ris|bib|bibtex|enw|nbib|txt)$/i
const count = (n: number, one: string, more = `${one}s`) => `${n} ${n === 1 ? one : more}`

export function AddPapers({
  papers,
  tree,
  folder,
  files,
  onClose,
  onOpen,
  onByHand,
}: {
  papers: Paper[]
  tree: FolderNode[]
  /** The folder that is open in the library, to begin with. */
  folder: string
  /** Files dropped on the library before this opened. */
  files?: File[]
  onClose: () => void
  onOpen: (p: Paper) => void
  onByHand: () => void
}) {
  const { storage } = useStorage()
  const [settings] = usePaperSettings()
  const { busy, error, run } = useAction()
  const [text, setText] = useState('')
  const [items, setItems] = useState<Item[]>([])
  const [into, setInto] = useState(folder)
  const [tags, setTags] = useState('')
  const [over, setOver] = useState(false)
  const picker = useRef<HTMLInputElement>(null)
  const pdfFor = useRef<string | null>(null)
  const pdfPicker = useRef<HTMLInputElement>(null)
  const alive = useRef(true)
  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
    }
  }, [])

  const patch = useCallback((id: string, p: Partial<Item>) => alive.current && setItems((list) => list.map((i) => (i.id === id ? { ...i, ...p } : i))), [])

  /** Finds out what a piece of text is. Lines are asked for one after another, as the catalogues want. */
  const resolve = useCallback(
    async (id: string, asked: string, pdfTitle?: string) => {
      const query = readCitations(asked)[0]
      const q = query && 'query' in query ? query.query : { text: asked }
      const guess: PaperMeta = pdfTitle ? { ...emptyMeta(), title: pdfTitle } : guessFromText(asked)
      const number = q.doi ? 'DOI' : q.pmid ? 'PMID' : q.pmcid ? 'PMCID' : null
      if (!settings.lookup) {
        patch(id, { state: 'check', options: [guess], note: 'Read from the text itself, because looking papers up is switched off in Settings.' })
        return
      }
      try {
        const found = await lookUp(q)
        if (!found) patch(id, { state: 'failed', options: [guess], note: number ? `Neither Crossref nor Europe PMC knows this ${number}.` : 'No match was found for this text.' })
        else if (found.sure) patch(id, { state: 'ready', options: [found.meta], note: `Found by ${number}.` })
        else patch(id, { state: 'check', options: [found.meta, ...found.others, guess], note: pdfTitle ? 'Best match for the title of this PDF.' : 'Best match for the text you pasted.' })
      } catch (e) {
        patch(id, { state: 'failed', options: [guess], note: e instanceof Error ? e.message : String(e) })
      }
    },
    [patch, settings.lookup],
  )

  // ---------------------------------------------------------------- text

  const itemsRef = useRef(items)
  itemsRef.current = items
  const readText = useCallback(
    (value: string) => {
      const wanted = value.trim() ? readCitations(value) : []
      const fresh: Item[] = []
      const keep = new Set<string>()
      for (const w of wanted) {
        const from = 'query' in w ? w.query.text : `${w.meta.doi ?? ''}${titleKey(w.meta.title)}`
        const had = itemsRef.current.find((i) => i.typed && i.from === from) ?? fresh.find((i) => i.from === from)
        if (had) {
          keep.add(had.id)
          continue
        }
        const id = crypto.randomUUID()
        fresh.push('query' in w ? { id, from, typed: true, state: 'working', options: [], at: 0, note: '' } : { id, from, typed: true, state: 'ready', options: [w.meta], at: 0, note: 'Read from the citation.' })
      }
      setItems((list) => [...list.filter((i) => !i.typed || keep.has(i.id)), ...fresh])
      void (async () => {
        for (const i of fresh.filter((i) => i.state === 'working')) await resolve(i.id, i.from)
      })()
    },
    [resolve],
  )
  useEffect(() => {
    const t = setTimeout(() => readText(text), 500)
    return () => clearTimeout(t)
  }, [text, readText])

  // ---------------------------------------------------------------- files

  const takeFiles = useCallback(
    async (list: File[]) => {
      for (const file of list) {
        if (isPdf(file)) {
          const id = crypto.randomUUID()
          setItems((was) => [...was, { id, from: file.name, typed: false, state: 'working', options: [], at: 0, note: 'Reading the PDF…', pdf: file }])
          try {
            await checkPdf(file)
            const { closePdf, openPdf, pdfClues } = await import('./pdf')
            const doc = await openPdf(file)
            const clues = await pdfClues(doc).finally(() => closePdf(doc))
            if (clues.doi) await resolve(id, clues.doi)
            else if (clues.title) await resolve(id, clues.title, clues.title)
            else patch(id, { state: 'check', options: [{ ...emptyMeta(), title: file.name.replace(/\.pdf$/i, '').replace(/[_-]+/g, ' ') }], note: 'This PDF names no DOI and no title that could be read. Correct the entry after adding it.' })
          } catch (e) {
            patch(id, { state: 'failed', options: [], note: e instanceof Error ? e.message : String(e) })
          }
        } else if (CITATION_FILE.test(file.name)) {
          const parsed = readCitations(await file.text())
          const fresh: Item[] = parsed.map((p) =>
            'meta' in p
              ? { id: crypto.randomUUID(), from: file.name, typed: false, state: 'ready', options: [p.meta], at: 0, note: `From ${file.name}.` }
              : { id: crypto.randomUUID(), from: p.query.text, typed: false, state: 'working', options: [], at: 0, note: '' },
          )
          if (!fresh.length) fresh.push({ id: crypto.randomUUID(), from: file.name, typed: false, state: 'failed', options: [], at: 0, note: 'There are no citations in this file.' })
          setItems((was) => [...was, ...fresh])
          for (const i of fresh.filter((i) => i.state === 'working')) await resolve(i.id, i.from)
        } else {
          setItems((was) => [...was, { id: crypto.randomUUID(), from: file.name, typed: false, state: 'failed', options: [], at: 0, note: 'Not a kind of file this reads. PDF, .ris, .bib, .enw and .nbib work.' }])
        }
      }
    },
    [patch, resolve],
  )
  const started = useRef(false)
  useEffect(() => {
    if (started.current || !files?.length) return
    started.current = true
    void takeFiles(files)
  }, [files, takeFiles])

  // ---------------------------------------------------------------- the list

  /** Already in the library, or the same as a line above it. */
  const twin = (i: Item, n: number): { paper: Paper } | 'above' | null => {
    const m = i.options[i.at]
    if (!m || i.state === 'working') return null
    const paper = findDuplicate(m, papers)
    if (paper) return { paper }
    const above = items.slice(0, n).filter((x) => x.state !== 'working' && x.options[x.at]).map((x) => x.options[x.at])
    return findDuplicate(m, above) ? 'above' : null
  }
  const lines = items.map((i, n) => ({ i, m: i.options[i.at] as PaperMeta | undefined, twin: twin(i, n) }))
  const ready = lines.filter((l) => l.i.state === 'ready' && !l.twin && l.m)
  const checking = lines.filter((l) => l.i.state === 'check' && !l.twin).length
  const working = lines.some((l) => l.i.state === 'working')

  const add = () =>
    run(async () => {
      const folders = tree.some((n) => n.id === into) ? [into] : []
      const extra = parseKeywords(tags)
      let last: Paper | null = null
      const landed = new Set<string>()
      const all = async () => {
        for (const { i, m } of ready) {
          const p = newPaper({ ...m!, keywords: parseKeywords([...m!.keywords, ...extra].join(';')) }, { folders })
          if (i.pdf) last = await attachPdf(storage, p, i.pdf)
          else {
            await savePaper(storage, p)
            last = p
          }
          landed.add(i.id)
        }
      }
      try {
        await storage.cache.together('papers', all)
      } finally {
        // What landed leaves the list, so a failure halfway never adds one twice.
        setItems((list) => list.filter((x) => !landed.has(x.id)))
      }
      setText('')
      if (last && !checking) onOpen(last)
    })

  const attachTo = (i: Item, p: Paper) =>
    run(async () => {
      await attachPdf(storage, p, i.pdf!)
      setItems((list) => list.filter((x) => x.id !== i.id))
    })

  return (
    <Dialog title="Add papers" onClose={onClose}>
      <label className="plabel" htmlFor="paste-papers">
        Paste or drop anything here
      </label>
      <div
        className={`dropbox${over ? ' over' : ''}`}
        onDragOver={(e) => {
          e.preventDefault()
          setOver(true)
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault()
          setOver(false)
          if (e.dataTransfer.files.length) void takeFiles([...e.dataTransfer.files])
          else setText((t) => [t, e.dataTransfer.getData('text/plain')].filter(Boolean).join('\n'))
        }}
      >
        <textarea
          id="paste-papers"
          rows={5}
          autoFocus
          value={text}
          placeholder={'10.1371/journal.pone.0235798\nTrager W, Jensen JB. Human malaria parasites in continuous culture. Science. 1976;193(4254):673-5.\nPMID: 24352242'}
          onChange={(e) => setText(e.target.value)}
          onPaste={(e) => {
            const dropped = [...e.clipboardData.files]
            if (!dropped.length) return
            e.preventDefault()
            void takeFiles(dropped)
          }}
        />
        <div className="dropbox-foot">
          <button className="btn sm" onClick={() => picker.current?.click()}>
            Choose files
          </button>
          <span className="hint">PDF, RIS, BibTeX, EndNote (.enw) and PubMed (.nbib) files. Text citations in any common style, DOI, PMID or PMCID.</span>
          <input
            ref={picker}
            type="file"
            multiple
            hidden
            accept=".pdf,.ris,.bib,.bibtex,.enw,.nbib,.txt"
            aria-label="Files to add"
            onChange={(e) => {
              void takeFiles([...(e.target.files ?? [])])
              e.target.value = ''
            }}
          />
          <input
            ref={pdfPicker}
            type="file"
            hidden
            accept=".pdf,application/pdf"
            aria-label="PDF for this paper"
            onChange={(e) => {
              const f = e.target.files?.[0]
              if (f && pdfFor.current) patch(pdfFor.current, { pdf: f })
              e.target.value = ''
            }}
          />
        </div>
      </div>

      {lines.length > 0 && (
        <div>
          <div className="plabel" role="status">
            {working ? 'Looking…' : `Found ${lines.filter((l) => l.m && l.i.state !== 'failed').length}`}
          </div>
          <ul className="found">
            {lines.map(({ i, m, twin }) => {
              const [word, tone] =
                i.state === 'working' ? ['Looking…', ''] : twin ? ['Already there', ''] : i.state === 'ready' ? ['Ready', 'ok'] : i.state === 'check' ? ['Please check', 'warn'] : ['Not found', 'bad']
              const said = twin === 'above' ? 'The same as another line in this list.' : twin ? `In ${tree.filter((n) => twin.paper.folders.includes(n.id)).map((n) => n.name).join(', ') || 'Unfiled'}.` : i.note
              return (
                <li key={i.id}>
                  <span className={`found-state ${tone}`}>{word}</span>
                  <span className="found-what">
                    <strong>{m?.title || i.from}</strong>
                    <small>
                      {m && i.state !== 'failed' && citeLine(m) ? `${citeLine(m)}. ` : ''}
                      {said}
                      {i.pdf && !twin ? ` PDF: ${i.pdf.name}` : ''}
                    </small>
                  </span>
                  <span className="found-do">
                    {i.state === 'check' && !twin && (
                      <button className="btn sm" onClick={() => patch(i.id, { state: 'ready' })}>
                        Right
                      </button>
                    )}
                    {i.state === 'check' && i.options.length > 1 && (
                      <button className="btn sm" onClick={() => patch(i.id, { at: (i.at + 1) % i.options.length, note: i.at + 2 === i.options.length ? 'As it is in the text itself.' : 'Another match.' })}>
                        Other match
                      </button>
                    )}
                    {i.state === 'ready' && !i.pdf && !twin && (
                      <button
                        className="btn sm"
                        onClick={() => {
                          pdfFor.current = i.id
                          pdfPicker.current?.click()
                        }}
                      >
                        Attach PDF
                      </button>
                    )}
                    {twin && twin !== 'above' && i.pdf && !twin.paper.file && (
                      <button className="btn sm primary" disabled={busy} onClick={() => void attachTo(i, twin.paper)}>
                        Attach this PDF
                      </button>
                    )}
                    {twin && twin !== 'above' && (
                      <button className="btn sm" onClick={() => onOpen(twin.paper)}>
                        Open it
                      </button>
                    )}
                    {i.state === 'failed' && m && (
                      <>
                        <button
                          className="btn sm"
                          onClick={() => {
                            patch(i.id, { state: 'working', note: '' })
                            void resolve(i.id, m.doi ?? (i.pdf ? m.title : i.from), i.pdf && !m.doi ? m.title : undefined)
                          }}
                        >
                          Try again
                        </button>
                        <button className="btn sm" onClick={() => patch(i.id, { state: 'ready', note: 'As it is in the text. Correct it after adding.' })}>
                          Add as it is
                        </button>
                      </>
                    )}
                    <button className="iconbtn" aria-label={`Leave out ${m?.title || i.from}`} title="Leave out" onClick={() => setItems((list) => list.filter((x) => x.id !== i.id))}>
                      ×
                    </button>
                  </span>
                </li>
              )
            })}
          </ul>
        </div>
      )}

      <div className="grid-two">
        <div className="field">
          <label htmlFor="add-folder">Put in folder</label>
          <select id="add-folder" className="input sm" value={into} onChange={(e) => setInto(e.target.value)}>
            <option value="none">Unfiled</option>
            {tree.map((n) => (
              <option key={n.id} value={n.id}>
                {`${'\u00a0\u00a0'.repeat(n.depth)}${n.name}`}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="add-tags">Tags</label>
          <input id="add-tags" className="input sm keepcase" value={tags} placeholder="synchronization, ML10" onChange={(e) => setTags(e.target.value)} />
        </div>
      </div>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <div className="pdialog-foot">
        <button className="btn" onClick={onByHand}>
          Type it in by hand
        </button>
        {checking > 0 && <span className="hint">{count(checking, 'match', 'matches')} still to check</span>}
        <button className="btn primary" disabled={busy || working || !ready.length} onClick={() => void add()}>
          {busy ? 'Adding…' : ready.length ? `Add ${count(ready.length, 'paper')}` : 'Add papers'}
        </button>
      </div>
    </Dialog>
  )
}

