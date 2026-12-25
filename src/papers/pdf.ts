import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
import type { PDFDocumentProxy, PDFPageProxy } from 'pdfjs-dist'
import { citedAnywhere, citedLine, type PlacedWords } from '../domain/paperFind'
import { cleanDoi, webUrl } from '../domain/papers'

// Everything that touches pdf.js (V2.31.0). It is half a megabyte with a
// worker twice that, so it is fetched the first time a PDF is opened or added
// and never before.

export type { PDFDocumentProxy, PDFPageProxy }
type Lib = typeof import('pdfjs-dist')
let lib: Promise<Lib> | null = null

export function pdfjs(): Promise<Lib> {
  lib ??= import('pdfjs-dist').then(
    (m) => {
      m.GlobalWorkerOptions.workerSrc = workerUrl
      return m
    },
    (e: unknown) => {
      lib = null // offline before it was ever fetched: the next try starts over
      throw e
    },
  )
  return lib
}

const BASE = `${import.meta.env.BASE_URL.replace(/\/$/, '')}/pdfjs`

export async function openPdf(file: Blob): Promise<PDFDocumentProxy> {
  const { getDocument } = await pdfjs()
  const at = new URL(BASE, location.href).href
  try {
    return await getDocument({
      data: new Uint8Array(await file.arrayBuffer()),
      // The app's security policy lets no WebAssembly run; pdf.js then uses
      // its plain-JavaScript decoders, which are served beside it.
      useWasm: false,
      wasmUrl: `${at}/wasm/`,
      standardFontDataUrl: `${at}/standard_fonts/`,
      cMapUrl: `${at}/cmaps/`,
      cMapPacked: true,
    }).promise
  } catch (e) {
    const name = (e as { name?: string }).name
    if (name === 'PasswordException') throw new Error('This PDF is locked with a password. Save a copy without one and attach that.')
    if (name === 'InvalidPDFException') throw new Error('This file is not a PDF that can be read. It may be damaged, or a web page saved under a .pdf name.')
    throw e
  }
}

/** Frees the worker's memory. A paper of 100 MB should not stay once its tab is left. */
export const closePdf = (doc: PDFDocumentProxy) => void doc.loadingTask.destroy().catch(() => undefined)

// ------------------------------------------------------------------ links in the PDF
//
// What a publisher put in: "Fig. 2" to the figure, "[14]" to the reference, a
// DOI to the web (V2.36.0). Only those; words that merely look like a
// reference are not guessed at.

export interface PdfLink {
  /** In fractions of the page, like the annotations. */
  x: number
  y: number
  w: number
  h: number
  /** A web page, or a place in this PDF: by name, or spelled out. */
  to: { url: string } | { dest: string | unknown[] }
}
export interface PdfPlace {
  page: number
  /** How far down that page, 0 to 1. */
  down: number
  /** How far across, where the link says so or the line was found. */
  across: number | null
  /** It is a caption: what it is about stands above it. */
  caption?: boolean
}

export async function pageLinks(doc: PDFDocumentProxy, n: number): Promise<PdfLink[]> {
  const page = await doc.getPage(n)
  const view = page.getViewport({ scale: 1 })
  const list = (await page.getAnnotations()) as { subtype?: string; rect: number[]; url?: string; dest?: string | unknown[] | null }[]
  return list.flatMap((a): PdfLink[] => {
    if (a.subtype !== 'Link') return []
    const url = webUrl(a.url)
    const to = url ? { url } : a.dest ? { dest: a.dest } : null
    if (!to) return [] // a script, a file on the author's disk, a "next page" button
    const [x1, y1] = view.convertToViewportPoint(a.rect[0], a.rect[1]) as [number, number]
    const [x2, y2] = view.convertToViewportPoint(a.rect[2], a.rect[3]) as [number, number]
    return [{ x: Math.min(x1, x2) / view.width, y: Math.min(y1, y2) / view.height, w: Math.abs(x2 - x1) / view.width, h: Math.abs(y2 - y1) / view.height, to }]
  })
}

async function placedWords(page: PDFPageProxy): Promise<PlacedWords[]> {
  const view = page.getViewport({ scale: 1 })
  const { items } = await page.getTextContent()
  return items.flatMap((i) => {
    if (!('str' in i) || !i.str.trim()) return []
    const [x, y] = view.convertToViewportPoint(i.transform[4] as number, (i.transform[5] as number) + i.height) as [number, number]
    return [{ str: i.str, x: x / view.width, y: y / view.height }]
  })
}

/** Where a link inside the PDF goes, or null when it leads nowhere. `words` is what the link stands on: "14" or "Fry et al., 2008". */
export async function linkPlace(doc: PDFDocumentProxy, dest: string | unknown[], words: string): Promise<PdfPlace | null> {
  const inPage = (v: number) => Math.min(1, Math.max(0, v))
  const spelled = typeof dest === 'string' ? await doc.getDestination(dest).catch(() => null) : dest
  const [ref, how, ...at] = (Array.isArray(spelled) ? spelled : []) as [unknown?, { name?: string }?, ...(number | null)[]]
  const page = typeof ref === 'number' ? ref + 1 : ref ? (await doc.getPageIndex(ref as Parameters<PDFDocumentProxy['getPageIndex']>[0]).catch(() => -1)) + 1 : 0
  if (!(page >= 1 && page <= doc.numPages)) {
    const pages = await Promise.all(Array.from({ length: Math.min(doc.numPages, 200) }, async (_, i) => placedWords(await doc.getPage(i + 1))))
    const found = citedAnywhere(words, pages)
    return found && { page: found.page, down: inPage(found.line.y), across: inPage(found.line.x), caption: found.caption }
  }
  const sheet = await doc.getPage(page)
  const view = sheet.getViewport({ scale: 1 })
  // Left and top of the place, in the order each kind of destination gives them.
  const [left, top] = how?.name === 'XYZ' ? [at[0], at[1]] : how?.name === 'FitH' || how?.name === 'FitBH' ? [null, at[0]] : how?.name === 'FitR' ? [at[0], at[3]] : [null, null]
  const [x, y] = typeof top === 'number' ? (view.convertToViewportPoint(left ?? 0, top) as [number, number]) : [0, 0]
  const down = inPage(y / view.height)
  const line = citedLine(words, await placedWords(sheet), down)
  return line ? { page, down: inPage(line.y), across: inPage(line.x) } : { page, down, across: left ? inPage(x / view.width) : null }
}

interface TextPiece {
  str: string
  hasEOL: boolean
  height: number
}
async function pieces(page: PDFPageProxy): Promise<TextPiece[]> {
  const content = await page.getTextContent()
  return content.items.filter((i): i is Extract<typeof i, { str: string }> => 'str' in i)
}

const join = (items: TextPiece[]) => items.map((i) => i.str + (i.hasEOL ? '\n' : '')).join('')

export async function pageText(doc: PDFDocumentProxy, n: number): Promise<string> {
  const page = await doc.getPage(n)
  return join(await pieces(page))
}

/** The words of the whole PDF, for the library's search. Long books stop at 200 pages. */
export async function allText(doc: PDFDocumentProxy): Promise<string> {
  const out: string[] = []
  for (let n = 1; n <= Math.min(doc.numPages, 200); n++) out.push(await pageText(doc, n))
  return out.join('\n')
}

export interface PdfClues {
  doi: string | null
  /** What looks like the title: the largest print on the first page, or the file's own. */
  title: string | null
}

/** What a PDF says about which paper it is. */
export async function pdfClues(doc: PDFDocumentProxy): Promise<PdfClues> {
  const info = (await doc.getMetadata().catch(() => null))?.info as Record<string, unknown> | undefined
  const said = Object.values(info ?? {}).filter((v): v is string => typeof v === 'string')
  let doi = said.map(cleanDoi).find(Boolean) ?? null
  const first = await pieces(await doc.getPage(1))
  // The first page names the paper itself; the DOIs of its references come later.
  for (let n = 1; !doi && n <= Math.min(2, doc.numPages); n++) {
    const text = n === 1 ? join(first) : await pageText(doc, n)
    // A DOI broken over two lines is only joined when it plainly goes on.
    doi = cleanDoi(text.replace(/(10\.\d{4,9}\/[^\s]*[./-])\n(?=[\w.])/g, '$1'))
  }
  return { doi, title: biggestPrint(first) ?? usable(info?.Title) }
}

const usable = (t: unknown): string | null => (typeof t === 'string' && t.trim().split(/\s+/).length >= 4 && !/\.(pdf|docx?|indd|tex)$/i.test(t.trim()) ? t.trim() : null)

function biggestPrint(items: TextPiece[]): string | null {
  const heights = [...new Set(items.filter((i) => i.str.trim()).map((i) => Math.round(i.height * 2) / 2))].sort((a, b) => b - a)
  for (const h of heights.slice(0, 4)) {
    const text = items
      .filter((i) => Math.abs(i.height - h) <= 0.5 || (!i.str.trim() && i.hasEOL))
      .map((i) => i.str + (i.hasEOL ? ' ' : ''))
      .join('')
      .replace(/\s+/g, ' ')
      .trim()
    // Larger still is often the journal's name, or a "Research article" banner.
    if (text.split(' ').length >= 4 && text.length <= 400) return text
  }
  return null
}
