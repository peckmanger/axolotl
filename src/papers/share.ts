import { cite, inText, spansHtml, spansText } from '../domain/citationStyles'
import type { PaperMark } from '../domain/paperMarks'
import type { CitationStyle, Paper } from '../domain/papers'

// Getting a paper, or a line of one, out of the library: the clipboard and downloads.

/** Rich text for Word and plain text for everything else, from one copy. */
export async function copyRich(html: string, text: string): Promise<void> {
  if (typeof ClipboardItem !== 'undefined' && navigator.clipboard?.write) {
    try {
      await navigator.clipboard.write([new ClipboardItem({ 'text/html': new Blob([html], { type: 'text/html' }), 'text/plain': new Blob([text], { type: 'text/plain' }) })])
      return
    } catch {
      // Some browsers take only plain text.
    }
  }
  await navigator.clipboard.writeText(text)
}

export function copyCitation(p: Paper, style: CitationStyle) {
  const spans = cite(p, style)
  return copyRich(spansHtml(spans), spansText(spans))
}

const escape = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

/** “The words” (Ariey et al., 2014), and the reference under it. */
export function copyQuote(p: Paper, m: PaperMark, style: CitationStyle) {
  const words = m.quote ? `“${m.quote}”` : m.text
  const spans = cite(p, style)
  return copyRich(`<p>${escape(words)} ${escape(inText(p))}</p><p>${spansHtml(spans)}</p>`, `${words} ${inText(p)}\n\n${spansText(spans)}`)
}

/** What goes into a protocol, an experiment or a note: plain text, since that part syncs and the paper does not. */
export function quoteText(p: Paper, m: PaperMark, style: CitationStyle): string {
  return [m.quote ? `“${m.quote}” ${inText(p)}` : inText(p), m.text.trim(), spansText(cite(p, style))].filter(Boolean).join('\n\n')
}

export function download(name: string, content: Blob | string, type = 'text/plain') {
  const url = URL.createObjectURL(typeof content === 'string' ? new Blob([content], { type: `${type};charset=utf-8` }) : content)
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}
