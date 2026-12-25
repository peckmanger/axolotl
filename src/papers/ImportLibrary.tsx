import { useMemo, useRef, useState } from 'react'
import { fileFinder, readLibrary, type ImportedLibrary, type ImportedPaper } from '../domain/libraryImport'
import { addsSomething, findDuplicate, mergeMissing, newPaper, paperRow, toPaper, type Paper, type PaperMeta } from '../domain/papers'
import { useAction } from '../lib/useAction'
import type { Row } from '../storage/kinds'
import type { Storage } from '../storage/storage'
import { useStorage } from '../storage/StorageProvider'
import { Dialog } from './Dialog'
import { savePaper, storePdf } from './usePapers'

// Bringing a whole library over (V2.31.0). First what is in it, then what
// would happen, and only then the import. Zotero and EndNote are read, never
// written to.

export interface LibraryFile {
  path: string
  file: File
}

export interface ImportPlan {
  fresh: { from: ImportedPaper; pdf: LibraryFile | null }[]
  /** Already here. `fills` when the import knows something the entry lacks. */
  known: { from: ImportedPaper; paper: Paper; pdf: LibraryFile | null; fills: boolean }[]
  /** The source says there is a PDF, but it is not in the folder that was chosen. */
  lost: number
}

/** What an import would do, worked out before anything is written. */
export function planImport(lib: ImportedLibrary, files: LibraryFile[], papers: Paper[]): ImportPlan {
  const find = fileFinder(files)
  const plan: ImportPlan = { fresh: [], known: [], lost: 0 }
  const taken: PaperMeta[] = []
  for (const from of lib.papers) {
    const pdf = from.pdf ? find(from.pdf) : null
    if (from.pdf && !pdf) plan.lost++
    const paper = findDuplicate(from.meta, papers)
    if (paper) plan.known.push({ from, paper, pdf: paper.file ? null : pdf, fills: addsSomething(paper, from.meta) || (!paper.notes && !!from.notes) || (!paper.file && !!pdf) })
    else if (!findDuplicate(from.meta, taken)) {
      plan.fresh.push({ from, pdf })
      taken.push(from.meta)
    }
  }
  return plan
}

export interface ImportDone {
  added: number
  filled: number
  pdfs: number
  problems: string[]
}

export async function runImport(storage: Storage, lib: ImportedLibrary, plan: ImportPlan, onProgress: (done: number, of: number) => void = () => undefined): Promise<ImportDone> {
  const done: ImportDone = { added: 0, filled: 0, pdfs: 0, problems: [] }
  // Folders first. One of the same name in the same place is the same folder,
  // so importing twice does not make two of each.
  const have = (await storage.cache.list('paper_folders')).map((r) => r.data)
  const folderIds = new Map<string, string>()
  const making = new Set<string>()
  const folderId = async (key: string): Promise<string | null> => {
    const known = folderIds.get(key)
    if (known) return known
    const f = lib.folders.find((x) => x.key === key)
    if (!f || making.has(key)) return null
    making.add(key)
    const parent = f.parent ? await folderId(f.parent) : null
    const same = have.find((h) => h.name === f.name && (h.parent_id ?? null) === parent)
    const id = same ? String(same.id) : crypto.randomUUID()
    if (!same) {
      const row = { id, name: f.name, parent_id: parent, deleted_at: null }
      await storage.save('paper_folders', row)
      have.push(row)
    }
    folderIds.set(key, id)
    return id
  }
  for (const f of lib.folders) await folderId(f.key)
  const placed = async (p: ImportedPaper) => (await Promise.all(p.folders.map(folderId))).filter((x): x is string => !!x)

  const total = plan.fresh.length + plan.known.length
  let n = 0
  const copy = async (p: Paper, pdf: LibraryFile | null): Promise<Paper> => {
    if (!pdf) return p
    try {
      const file = await storePdf(storage, p, pdf.file, pdf.file.name)
      done.pdfs++
      return { ...p, file }
    } catch (e) {
      done.problems.push(`${p.title}: ${e instanceof Error ? e.message : String(e)}`)
      return p
    }
  }
  for (const { from, pdf } of plan.fresh) {
    const p = newPaper(from.meta, { notes: from.notes, folders: await placed(from) })
    await savePaper(storage, await copy(p, pdf))
    done.added++
    onProgress(++n, total)
  }
  for (const { from, paper, pdf } of plan.known) {
    // Read again: the entry may have changed since the plan was made.
    const now = await storage.cache.get('papers', paper.id)
    const was = now ? toPaper(now.data) : paper
    const folders = [...new Set([...was.folders, ...(await placed(from))])]
    const next = await copy({ ...mergeMissing(was, from.meta), notes: was.notes ?? from.notes, folders }, was.file ? null : pdf)
    if (JSON.stringify(paperRow(next)) !== JSON.stringify(paperRow(was))) {
      await storage.save('papers', paperRow(next) as Row)
      done.filled++
    }
    onProgress(++n, total)
  }
  return done
}

const count = (n: number, one: string, more = `${one}s`) => `${n} ${n === 1 ? one : more}`

export function ImportLibrary({ papers, onClose }: { papers: Paper[]; onClose: () => void }) {
  const { storage } = useStorage()
  const { busy, error, setError, run } = useAction()
  const [source, setSource] = useState<'zotero' | 'endnote'>('zotero')
  const [lib, setLib] = useState<{ name: string; library: ImportedLibrary } | null>(null)
  const [files, setFiles] = useState<LibraryFile[]>([])
  const [progress, setProgress] = useState<[number, number] | null>(null)
  const [done, setDone] = useState<ImportDone | null>(null)
  const folder = useRef<HTMLInputElement>(null)
  const xml = useRef<HTMLInputElement>(null)
  // React has no name for the attribute that makes a file button choose a folder.
  const wholeFolder = { webkitdirectory: '' } as Record<string, string>

  const plan = useMemo(() => (lib ? planImport(lib.library, files, papers) : null), [lib, files, papers])

  const readXml = async (file: File) => {
    const library = readLibrary(await file.text())
    setSource(library.source)
    setLib({ name: file.name, library })
  }
  const takeFolder = (list: File[]) =>
    run(async () => {
      setFiles(list.map((file) => ({ path: file.webkitRelativePath || file.name, file })))
      // The export itself is in the folder for Zotero; for EndNote it may be.
      const main = list
        .filter((f) => /\.(rdf|xml)$/i.test(f.name) && (f.webkitRelativePath || f.name).split('/').length <= 2)
        .sort((a, b) => Number(/\.rdf$/i.test(b.name)) - Number(/\.rdf$/i.test(a.name)))[0]
      if (main) await readXml(main)
      else if (!lib) throw new Error(source === 'zotero' ? 'There is no .rdf file in that folder. Choose the folder Zotero made when it exported.' : 'There is no .xml file in that folder. Choose the XML file with the other button.')
    })

  const start = () =>
    run(async () => {
      if (!lib || !plan) return
      setProgress([0, plan.fresh.length + plan.known.length])
      try {
        setDone(await storage.cache.together('papers', () => runImport(storage, lib.library, plan, (n, of) => setProgress([n, of]))))
      } finally {
        setProgress(null)
      }
    })

  const pdfs = plan ? [...plan.fresh, ...plan.known].filter((x) => x.pdf).length : 0
  const pick = (s: 'zotero' | 'endnote') => {
    setSource(s)
    setLib(null)
    setFiles([])
    setError(null)
  }
  const option = (id: 'zotero' | 'endnote', name: string, how: string) => (
    <label className={`psource${source === id ? ' on' : ''}`}>
      <span>
        <input type="radio" name="source" checked={source === id} disabled={busy} onChange={() => pick(id)} />
        {name}
      </span>
      <small>{how}</small>
    </label>
  )

  return (
    <Dialog title="Import a library" onClose={() => !busy && onClose()}>
      {done ? (
        <>
          <p className="notice" role="status">
            {count(done.added, 'paper')} added, {count(done.pdfs, 'PDF')} copied
            {done.filled ? `, ${count(done.filled, 'entry', 'entries')} completed` : ''}.
          </p>
          {done.problems.length > 0 && (
            <>
              <p>These PDFs could not be copied. The papers are in the library without them.</p>
              <ul className="found plain">
                {done.problems.map((p) => (
                  <li key={p}>{p}</li>
                ))}
              </ul>
            </>
          )}
          <div className="pdialog-foot">
            <button className="btn primary" onClick={onClose}>
              Done
            </button>
          </div>
        </>
      ) : (
        <>
          <div className="psources" role="radiogroup" aria-label="Where from">
            {option('zotero', 'Zotero', 'In Zotero: File, Export Library, format Zotero RDF, with Export Files and Export Notes ticked. Then choose that folder here.')}
            {option('endnote', 'EndNote', 'In EndNote: File, Export, format XML. Then choose that file, and the library’s .Data folder for the PDFs.')}
          </div>
          <div className="dropbox pchoose">
            {source === 'endnote' && (
              <button className="btn sm" disabled={busy} onClick={() => xml.current?.click()}>
                Choose XML file
              </button>
            )}
            <button className="btn sm" disabled={busy} onClick={() => folder.current?.click()}>
              {source === 'endnote' ? 'Choose .Data folder' : 'Choose folder'}
            </button>
            {lib ? (
              <span>
                <strong>{lib.name}</strong> <span className="muted">{[count(lib.library.papers.length, 'paper'), files.length ? count(pdfs, 'PDF') : null, lib.library.folders.length ? count(lib.library.folders.length, 'folder') : null].filter(Boolean).join(', ')}</span>
              </span>
            ) : (
              <span className="hint">The browser may ask whether to upload the files. They stay on this computer.</span>
            )}
            <input
              ref={folder}
              type="file"
              hidden
              multiple
              aria-label="Library folder"
              {...wholeFolder}
              onChange={(e) => {
                const list = [...(e.target.files ?? [])]
                e.target.value = ''
                if (list.length) void takeFolder(list)
              }}
            />
            <input
              ref={xml}
              type="file"
              hidden
              accept=".xml"
              aria-label="EndNote XML file"
              onChange={(e) => {
                const f = e.target.files?.[0]
                e.target.value = ''
                if (f) void run(() => readXml(f))
              }}
            />
          </div>
          {error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}
          {plan && lib && (
            <div>
              <div className="plabel">What happens</div>
              <ul className="found plan">
                <li>
                  <b>{plan.fresh.length}</b> {plan.fresh.length === 1 ? 'new paper is' : 'new papers are'} added, with tags and notes
                </li>
                {plan.known.length > 0 && (
                  <li>
                    <b>{plan.known.length}</b> {plan.known.length === 1 ? 'is' : 'are'} already in Axolotl. Missing details are filled in, nothing is overwritten
                  </li>
                )}
                <li>
                  <b>{pdfs}</b> {pdfs === 1 ? 'PDF is' : 'PDFs are'} copied into your Axolotl folder
                </li>
                {plan.lost > 0 && (
                  <li>
                    <b>{plan.lost}</b> {plan.lost === 1 ? 'PDF is' : 'PDFs are'} named in the library but not in {files.length ? 'the folder you chose' : 'reach yet: choose the folder they are in'}
                  </li>
                )}
                {lib.library.source === 'zotero' ? (
                  lib.library.folders.length > 0 && (
                    <li>
                      <b>{lib.library.folders.length}</b> {lib.library.folders.length === 1 ? 'folder is' : 'folders are'} recreated. You can move them into projects afterwards
                    </li>
                  )
                ) : (
                  <li>
                    <b>0</b> folders: EndNote leaves its groups out of the export
                  </li>
                )}
              </ul>
            </div>
          )}
          <p className="hint">Your Zotero or EndNote library is only read, never changed. Highlights made inside Zotero or EndNote do not come along.</p>
          <div className="pdialog-foot">
            {progress && (
              <span role="status">
                {progress[0]} of {progress[1]}
              </span>
            )}
            <button className="btn primary" disabled={busy || !plan || (!plan.fresh.length && !plan.known.some((k) => k.fills))} onClick={() => void start()}>
              {busy && progress ? 'Importing…' : plan?.fresh.length ? `Import ${count(plan.fresh.length, 'paper')}` : plan?.known.some((k) => k.fills) ? 'Fill in what is missing' : 'Import'}
            </button>
          </div>
        </>
      )}
    </Dialog>
  )
}
