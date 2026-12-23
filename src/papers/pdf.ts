import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
import type { PDFDocumentProxy, PDFPageProxy } from 'pdfjs-dist'
import { cleanDoi } from '../domain/papers'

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
