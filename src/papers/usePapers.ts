import { useCallback, useEffect, useMemo, useSyncExternalStore } from 'react'
import { useProjects } from '../projects/ProjectsPages'
import {
  folderTree,
  PAPER_SETTINGS_DEFAULTS,
  paperPath,
  paperRow,
  pdfFileName,
  toPaper,
  toPaperFolder,
  toPaperSettings,
  type FolderNode,
  type Paper,
  type PaperFile,
  type PaperFolder,
  type PaperSettings,
} from '../domain/papers'
import type { Row } from '../storage/kinds'
import type { Storage } from '../storage/storage'
import { MAX_PAPER_BYTES } from '../storage/folder/folderStore'
import { useOptionalRecords, useOptionalStorage } from '../storage/StorageProvider'

// The paper library's records, its settings, and what can be done to a paper
// (V2.31.0). Kept apart from the pages so Search and Settings can use them.

export function usePapers(): Paper[] {
  const records = useOptionalRecords('papers')
  return useMemo(() => records.map((r) => toPaper(r.data)).filter((p) => !p.deleted_at), [records])
}

export function usePaperFolders(): PaperFolder[] {
  const records = useOptionalRecords('paper_folders')
  return useMemo(() => records.map((r) => toPaperFolder(r.data)).filter((f) => !f.deleted_at), [records])
}

export function useFolderTree(): FolderNode[] {
  const projects = useProjects().live
  const folders = usePaperFolders()
  return useMemo(() => folderTree(projects, folders), [projects, folders])
}

// ------------------------------------------------------------------ settings
//
// Kept in the folder, so the labels travel with the annotations they name,
// with a copy in this browser so the table opens the way you left it. The
// demo cannot write to its folder; there the copy is all there is.

const ID = 'papers'
const LOCAL = 'axolotl:papers'
const listeners = new Set<() => void>()
let current: PaperSettings | null = null

export function paperSettings(): PaperSettings {
  if (current) return current
  try {
    current = toPaperSettings(JSON.parse(localStorage.getItem(LOCAL) ?? 'null') as Record<string, unknown> | null)
  } catch {
    current = PAPER_SETTINGS_DEFAULTS
  }
  return current
}

function setCurrent(s: PaperSettings) {
  if (JSON.stringify(s) === JSON.stringify(paperSettings())) return
  current = s
  try {
    localStorage.setItem(LOCAL, JSON.stringify(s))
  } catch {
    // private window: the folder still holds it
  }
  listeners.forEach((l) => l())
}

/** For tests. */
export function clearPaperSettingsForTests() {
  current = null
}

const subscribe = (l: () => void) => {
  listeners.add(l)
  return () => {
    listeners.delete(l)
  }
}

let writing: ReturnType<typeof setTimeout> | undefined

/** The settings and a way to change them. Changes show at once and reach the folder a moment later. */
export function usePaperSettings(): [PaperSettings, (patch: Partial<PaperSettings>) => void] {
  const settings = useSyncExternalStore(subscribe, paperSettings, paperSettings)
  const storage = useOptionalStorage()
  const change = useCallback(
    (patch: Partial<PaperSettings>) => {
      setCurrent({ ...paperSettings(), ...patch })
      clearTimeout(writing)
      writing = setTimeout(() => {
        if (storage?.folder.ready && !storage.readOnly) void storage.save('paper_settings', { id: ID, ...paperSettings(), deleted_at: null } as unknown as Row).catch(() => undefined)
      }, 400)
    },
    [storage],
  )
  return [settings, change]
}

/** Takes over what the folder says, when it was changed elsewhere. In the shell, like the working hours. */
export function PaperSettingsSync() {
  const records = useOptionalRecords('paper_settings')
  useEffect(() => {
    const row = records.find((r) => r.id === ID)
    if (row) setCurrent(toPaperSettings(row.data))
  }, [records])
  return null
}

// ------------------------------------------------------------------ what is done to a paper

export const savePaper = (storage: Storage, p: Paper) => storage.save('papers', paperRow(p) as Row)

/**
 * The same change to several papers, one after the other. Each is read again
 * first, so an edit made meanwhile is kept. `back` collects what the changed
 * fields held before, for undoing it.
 */
export async function changePapers(storage: Storage, ids: string[], change: (p: Paper) => Partial<Paper> | null, back: Map<string, Partial<Paper>>, onProgress: (done: number, of: number) => void = () => undefined): Promise<void> {
  let n = 0
  await storage.cache.together('papers', async () => {
    for (const id of ids) {
      const row = await storage.cache.get('papers', id)
      const p = row && toPaper(row.data)
      const patch = p && change(p)
      if (p && patch) {
        await savePaper(storage, { ...p, ...patch })
        back.set(id, Object.fromEntries((Object.keys(patch) as (keyof Paper)[]).map((k) => [k, p[k]])))
      }
      onProgress(++n, ids.length)
    }
  })
}

export const isPdf = (f: { name: string; type?: string }) => /\.pdf$/i.test(f.name) || f.type === 'application/pdf'

/** Reads the first bytes, because a login page saved as "paper.pdf" is a common way to lose one. */
export async function checkPdf(file: File | Blob, name = file instanceof File ? file.name : 'This file'): Promise<void> {
  if (file.size > MAX_PAPER_BYTES) throw new Error(`${name} is ${Math.round(file.size / 1024 / 1024)} MB. The limit is ${MAX_PAPER_BYTES / 1024 / 1024} MB.`)
  const start = new TextDecoder('latin1').decode(await file.slice(0, 1024).arrayBuffer())
  if (!start.includes('%PDF-')) throw new Error(`${name} is not a PDF. It may be a web page saved under a .pdf name.`)
}

/** Copies a PDF into the folder. The entry that names it is saved by the caller, after. */
export async function storePdf(storage: Storage, p: Pick<Paper, 'authors' | 'year' | 'title'>, file: Blob, original: string): Promise<PaperFile> {
  await checkPdf(file, original)
  const stored: PaperFile = { name: pdfFileName(p), original, bytes: file.size }
  await storage.folder.writeBinary(paperPath(stored), file)
  return stored
}

/** Attaches a PDF to an entry, in place of the one it had. */
export async function attachPdf(storage: Storage, p: Paper, file: File): Promise<Paper> {
  if (storage.readOnly) await savePaper(storage, p) // says that the demo keeps nothing
  const stored = await storePdf(storage, p, file, file.name)
  const next = { ...p, file: stored }
  try {
    await savePaper(storage, next)
  } catch (e) {
    await storage.folder.removePaperFile(paperPath(stored)).catch(() => undefined)
    throw e
  }
  if (p.file) await storage.folder.removePaperFile(paperPath(p.file)).catch(() => undefined)
  void indexText(storage, next)
  return next
}

/** Off this computer for good: the entry, its annotations and its PDF. */
export async function purgePaper(storage: Storage, p: Paper): Promise<void> {
  await storage.purge('papers', [p.id])
  await storage.purge('paper_marks', [p.id])
  if (p.file && storage.folder.ready) await storage.folder.removePaperFile(paperPath(p.file))
  await storage.cache.deleteMeta(textKey(p.id))
}

/** Removes a folder. The papers in it stay, and so do folders under it, one level up. */
export async function removeFolder(storage: Storage, folder: PaperFolder, papers: Paper[], folders: PaperFolder[]): Promise<void> {
  for (const p of papers.filter((p) => p.folders.includes(folder.id))) await savePaper(storage, { ...p, folders: p.folders.filter((id) => id !== folder.id) })
  for (const f of folders.filter((f) => f.parent_id === folder.id)) await storage.save('paper_folders', { ...f, parent_id: folder.parent_id, deleted_at: null } as unknown as Row)
  await storage.purge('paper_folders', [folder.id])
}

// ------------------------------------------------------------------ the words in the PDFs
//
// Read once per PDF and kept in this browser only, since they can always be
// read again.

const textKey = (id: string) => `paper-text:${id}`
interface StoredText {
  file: string
  text: string
}

export async function indexText(storage: Storage, p: Paper): Promise<string> {
  if (!p.file) return ''
  const had = await storage.cache.getMeta<StoredText>(textKey(p.id))
  if (had?.file === p.file.name) return had.text
  try {
    const blob = await storage.folder.readBinary(paperPath(p.file))
    if (!blob) return ''
    const { allText, closePdf, openPdf } = await import('./pdf')
    const doc = await openPdf(blob)
    try {
      const text = (await allText(doc))
        .replace(/-\n(?=\p{Ll})/gu, '')
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/\s+/g, ' ')
        .slice(0, 600_000)
      await storage.cache.setMeta(textKey(p.id), { file: p.file.name, text } satisfies StoredText)
      return text
    } finally {
      closePdf(doc)
    }
  } catch {
    return '' // an unreadable PDF is only not searchable
  }
}
