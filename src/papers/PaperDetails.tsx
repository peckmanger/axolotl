import { useEffect, useRef, useState, type ReactNode } from 'react'
import { countText, toMarks } from '../domain/paperMarks'
import {
  allKeywords,
  PAPER_STATUSES,
  PAPER_TYPES,
  paperPath,
  parseKeywords,
  RELEVANCES,
  shortName,
  type FolderNode,
  type Paper,
  type PaperStatus,
  type PaperType,
  type Relevance,
} from '../domain/papers'
import { useAction } from '../lib/useAction'
import { useRecords, useStorage } from '../storage/StorageProvider'
import { authorLine, megabytes, placeLine } from './format'
import { copyCitation, download } from './share'
import { attachPdf, savePaper, usePaperSettings } from './usePapers'

// What is known about one paper, on the right of the library and of the
// reader. What you change most is changed here, without opening a form.

/** A field that saves when you leave it, so a save under way never eats a keystroke. */
function Lazy({ value, onSave, label, rows, placeholder, id }: { value: string; onSave: (v: string) => void; label: string; rows: number; placeholder?: string; id: string }) {
  const [text, setText] = useState(value)
  const [was, setWas] = useState(value)
  if (value !== was) {
    setWas(value)
    setText(value)
  }
  // Left for another paper or another tab with the words still in the box: they are saved all the same.
  const latest = useRef({ text, value, onSave })
  latest.current = { text, value, onSave }
  useEffect(
    () => () => {
      const l = latest.current
      if (l.text !== l.value) l.onSave(l.text)
    },
    [],
  )
  return <textarea id={id} className="input sm keepcase" rows={rows} aria-label={label} value={text} placeholder={placeholder} onChange={(e) => setText(e.target.value)} onBlur={() => text !== value && onSave(text)} />
}

const Row = ({ name, children }: { name: string; children: ReactNode }) => (
  <>
    <dt>{name}</dt>
    <dd>{children}</dd>
  </>
)

export function PaperNotes({ paper }: { paper: Paper }) {
  const { storage } = useStorage()
  const { error, run } = useAction()
  return (
    <>
      <Lazy key={paper.id} id={`notes-${paper.id}`} label="Notes" rows={6} value={paper.notes ?? ''} placeholder="Write a note about this paper" onSave={(v) => void run(() => savePaper(storage, { ...paper, notes: v || null }))} />
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </>
  )
}

export function PaperDetails({
  paper,
  papers,
  tree,
  canWrite,
  onOpen,
  onEdit,
  onDelete,
  bare,
}: {
  paper: Paper
  papers: Paper[]
  tree: FolderNode[]
  canWrite: boolean
  /** Not given in the reader, where the PDF is already open. */
  onOpen?: () => void
  onEdit: () => void
  onDelete: () => void
  /** In the reader the notes and annotations have tabs of their own. */
  bare?: boolean
}) {
  const { storage } = useStorage()
  const [settings] = usePaperSettings()
  const { busy, error, run } = useAction()
  const [said, setSaid] = useState<string | null>(null)
  const [tag, setTag] = useState('')
  const picker = useRef<HTMLInputElement>(null)
  const marks = toMarks(useRecords('paper_marks').find((r) => r.id === paper.id)?.data)
  const save = (patch: Partial<Paper>) => void run(() => savePaper(storage, { ...paper, ...patch }))
  const say = (what: string) => {
    setSaid(what)
    setTimeout(() => setSaid(null), 2500)
  }

  const saveCopy = () =>
    run(async () => {
      const blob = await storage.folder.readBinary(paperPath(paper.file!))
      if (!blob) throw new Error('The PDF is not in the folder any more. It may still be downloading from iCloud or OneDrive.')
      download(`${shortName(paper)}.pdf`, blob)
    })

  return (
    <div className="pdetails">
      <h2>{paper.title || 'Untitled paper'}</h2>
      <div className="actions tight">
        {onOpen && paper.file && (
          <button className="btn primary sm" onClick={onOpen}>
            Open PDF
          </button>
        )}
        {!paper.file && canWrite && (
          <button className="btn primary sm" disabled={busy} onClick={() => picker.current?.click()}>
            Attach PDF
          </button>
        )}
        <button className="btn sm" onClick={() => void run(() => copyCitation(paper, settings.style)).then(() => say('Copied'))}>
          {said ?? 'Copy citation'}
        </button>
        <input
          ref={picker}
          type="file"
          hidden
          accept=".pdf,application/pdf"
          aria-label="PDF to attach"
          onChange={(e) => {
            const f = e.target.files?.[0]
            e.target.value = ''
            if (f) void run(() => attachPdf(storage, paper, f))
          }}
        />
      </div>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <dl>
        {paper.authors.length > 0 && <Row name="Authors">{authorLine(paper)}</Row>}
        {placeLine(paper) && <Row name={paper.form === 'chapter' ? 'Book' : 'Journal'}>{placeLine(paper)}</Row>}
        {paper.year && <Row name="Year">{paper.year}</Row>}
        {paper.doi && (
          <Row name="DOI">
            <a href={`https://doi.org/${paper.doi}`} target="_blank" rel="noopener noreferrer">
              {paper.doi}
            </a>
          </Row>
        )}
        {paper.pmid && (
          <Row name="PMID">
            <a href={`https://pubmed.ncbi.nlm.nih.gov/${paper.pmid}/`} target="_blank" rel="noopener noreferrer">
              {paper.pmid}
            </a>
          </Row>
        )}
        {!paper.doi && paper.url && (
          <Row name="Web">
            <a href={paper.url} target="_blank" rel="noopener noreferrer">
              {paper.url}
            </a>
          </Row>
        )}
        <Row name="Type">
          <select className="input sm" aria-label="Type" disabled={!canWrite} value={paper.type} onChange={(e) => save({ type: e.target.value as PaperType })}>
            {PAPER_TYPES.map((t) => (
              <option key={t.id} value={t.id}>
                {t.label}
              </option>
            ))}
          </select>
        </Row>
        <Row name="Relevance">
          <select className="input sm" aria-label="Relevance" disabled={!canWrite} value={paper.relevance ?? ''} onChange={(e) => save({ relevance: (e.target.value || null) as Relevance | null })}>
            <option value="">Not set</option>
            {RELEVANCES.map((t) => (
              <option key={t.id} value={t.id}>
                {t.label}
              </option>
            ))}
          </select>
        </Row>
        <Row name="Status">
          <select className="input sm" aria-label="Status" disabled={!canWrite} value={paper.status} onChange={(e) => save({ status: e.target.value as PaperStatus })}>
            {PAPER_STATUSES.map((t) => (
              <option key={t.id} value={t.id}>
                {t.label}
              </option>
            ))}
          </select>
        </Row>
        <Row name="Folders">
          <span className="pchips">
            {tree
              .filter((n) => paper.folders.includes(n.id))
              .map((n) => (
                <span className="pchip" key={n.id}>
                  {n.name}
                  {canWrite && (
                    <button aria-label={`Take out of ${n.name}`} title="Take out of this folder" onClick={() => save({ folders: paper.folders.filter((id) => id !== n.id) })}>
                      ×
                    </button>
                  )}
                </span>
              ))}
          </span>
          {canWrite && (
            <select className="input sm" aria-label="Add to folder" value="" onChange={(e) => e.target.value && save({ folders: [...paper.folders, e.target.value] })}>
              <option value="">Add to folder…</option>
              {tree
                .filter((n) => !paper.folders.includes(n.id))
                .map((n) => (
                  <option key={n.id} value={n.id}>
                    {`${'\u00a0\u00a0'.repeat(n.depth)}${n.name}`}
                  </option>
                ))}
            </select>
          )}
        </Row>
        <Row name="Tags">
          <span className="pchips">
            {paper.keywords.map((k) => (
              <span className="pchip" key={k}>
                {k}
                {canWrite && (
                  <button aria-label={`Remove tag ${k}`} title="Remove" onClick={() => save({ keywords: paper.keywords.filter((x) => x !== k) })}>
                    ×
                  </button>
                )}
              </span>
            ))}
          </span>
          {canWrite && (
            <form
              onSubmit={(e) => {
                e.preventDefault()
                if (!tag.trim()) return
                save({ keywords: parseKeywords([...paper.keywords, tag].join(';')) })
                setTag('')
              }}
            >
              <input className="input sm keepcase" aria-label="Add a tag" list="paper-tags" placeholder="Add a tag" value={tag} onChange={(e) => setTag(e.target.value)} />
              <datalist id="paper-tags">
                {allKeywords(papers)
                  .filter((k) => !paper.keywords.includes(k))
                  .map((k) => (
                    <option key={k} value={k} />
                  ))}
              </datalist>
            </form>
          )}
        </Row>
        <Row name="Comments">
          {canWrite ? (
            <Lazy key={paper.id} id={`comments-${paper.id}`} label="Comments" rows={2} value={paper.comments ?? ''} placeholder="Shown in the table" onSave={(v) => save({ comments: v.trim() || null })} />
          ) : (
            (paper.comments ?? 'None')
          )}
        </Row>
        {paper.file && (
          <Row name="File">
            {paper.file.original} <span className="muted nowrap">({megabytes(paper.file.bytes)})</span>
            <span className="plinks">
              <button className="linkbtn" onClick={() => void saveCopy()}>
                Save a copy
              </button>
              {canWrite && (
                <button className="linkbtn" onClick={() => (!marks.length || confirm('This paper has annotations. They stay, but may not fit another version of the PDF. Go on?')) && picker.current?.click()}>
                  Replace
                </button>
              )}
            </span>
          </Row>
        )}
      </dl>
      {!bare && (
        <>
          <section>
            <h3>Annotations</h3>
            <p>{paper.file ? countText(marks) : 'No PDF yet'}</p>
          </section>
          <section>
            <h3>Notes</h3>
            {canWrite ? <PaperNotes paper={paper} /> : <p>{paper.notes ?? 'None'}</p>}
          </section>
        </>
      )}
      {paper.abstract && (
        <details>
          <summary>Abstract</summary>
          <p>{paper.abstract}</p>
        </details>
      )}
      {canWrite && (
        <div className="actions tight">
          <button className="btn sm" onClick={onEdit}>
            Edit entry
          </button>
          <button className="btn sm quiet-danger" disabled={busy} onClick={onDelete}>
            Delete
          </button>
        </div>
      )}
    </div>
  )
}
