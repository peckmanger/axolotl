import { PLATFORM } from '../lib/platform'
import { useMemo, useState } from 'react'
import { SidePanel, Tabs } from '../shell/SidePanel'
import type { ExportDoc } from './document'
import { fileName, FORMATS, renderAs, type FormatId } from './render'

// Export in whichever shape the next tool wants: Markdown for a repository,
// plain text for eLabFTW (which keeps no markup), or the browser's own print
// dialogue for an A4 PDF. The text is on screen before you commit to it.

function download(text: string, name: string, mime: string) {
  // Windows tools (Notepad before 2018, some instrument PCs) expect CRLF line ends in a .txt.
  const body = PLATFORM.os === 'windows' && mime === 'text/plain' ? text.replace(/\r?\n/g, '\r\n') : text
  const url = URL.createObjectURL(new Blob([body], { type: `${mime};charset=utf-8` }))
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 4000)
}

/**
 * Phones and tablets: iOS (Safari and the installed app alike) will not print
 * a hidden frame; it prints the app page behind it, or nothing. So there the
 * page goes into the app's own document, in a shadow root so its styles stay
 * its own, everything else is hidden for printing, and the window prints.
 */
const printsFrames = () => !(PLATFORM.os === 'ios' || PLATFORM.os === 'android')

function printInPlace(html: string) {
  if (typeof window.print !== 'function') return false
  const parsed = new DOMParser().parseFromString(html, 'text/html')
  const css = [...parsed.querySelectorAll('style')].map((s) => s.textContent ?? '').join('\n')
  const host = document.createElement('div')
  host.className = 'print-host'
  const root = host.attachShadow({ mode: 'open' })
  // `body` rules of the page apply to the shadow root's wrapper instead.
  root.innerHTML = `<style>${css.replace(/\bbody\b/g, '.print-body')}</style><div class="print-body">${parsed.body.innerHTML}</div>`
  // @page only works in the document itself, and so does hiding the app.
  const page = document.createElement('style')
  page.textContent = `${css.match(/@page\s*{[^}]*}/)?.[0] ?? ''}
    @media screen { .print-host { display: none; } }
    @media print { body > *:not(.print-host) { display: none !important; } html, body { background: #fff !important; } }`
  document.head.appendChild(page)
  document.body.appendChild(host)
  let done = false
  const clean = () => {
    if (done) return
    done = true
    host.remove()
    page.remove()
    window.removeEventListener('afterprint', clean)
  }
  window.addEventListener('afterprint', clean)
  // iOS returns from print() at once; afterprint fires when the sheet closes.
  setTimeout(() => {
    window.print()
    setTimeout(clean, 120_000)
  }, 50)
  return true
}

/** Lays the page out in a hidden frame and opens the print dialogue on it. */
function printHtml(html: string) {
  if (!printsFrames()) return printInPlace(html)
  const frame = document.createElement('iframe')
  frame.setAttribute('aria-hidden', 'true')
  frame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0'
  document.body.appendChild(frame)
  const doc = frame.contentDocument
  if (!doc) return false
  doc.open()
  doc.write(html)
  doc.close()
  const go = () => {
    frame.contentWindow?.focus()
    frame.contentWindow?.print()
    setTimeout(() => frame.remove(), 60_000)
  }
  if (doc.readyState === 'complete') go()
  else frame.onload = go
  return true
}

/** Opens the print dialogue on any whole HTML page the app made. */
export function printPage(html: string): boolean {
  return printHtml(html)
}

export function ExportPanel({ doc, onClose }: { doc: ExportDoc; onClose: () => void }) {
  const [format, setFormat] = useState<FormatId>('markdown')
  const [said, setSaid] = useState('')
  const text = useMemo(() => renderAs(doc, format), [doc, format])
  const meta = FORMATS.find((f) => f.id === format)!
  const say = (m: string) => {
    setSaid(m)
    setTimeout(() => setSaid(''), 2500)
  }

  return (
    <SidePanel title="Export" onClose={onClose}>
      <div className="stack">
        <Tabs tabs={FORMATS.map((f) => ({ id: f.id, label: f.label }))} value={format} onChange={setFormat} />
        <p className="hint">
          {format === 'markdown'
            ? 'Headings, tables and tick boxes, for anything that reads Markdown.'
            : format === 'text'
              ? 'No markup at all, with the tables spaced out by hand. This is the one to paste into eLabFTW.'
              : PLATFORM.os === 'ios'
                ? 'Opens the print sheet. To keep a PDF, tap Share (or pinch out on the preview) and choose Save to Files.'
                : 'Opens your print dialogue. Choose "Save as PDF" as the destination for an A4 file.'}
        </p>
        <div className="actions">
          {format === 'pdf' ? (
            <button className="btn primary" onClick={() => (printHtml(text) ? say('Print dialogue opened.') : say('The browser would not open a print view.'))}>
              Print or save as PDF
            </button>
          ) : (
            <>
              <button
                className="btn primary"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(text)
                    say('Copied.')
                  } catch {
                    say('The browser would not let me copy. Select the text below instead.')
                  }
                }}
              >
                Copy
              </button>
              <button className="btn" onClick={() => download(text, fileName(doc, meta.ext), meta.mime)}>
                Download .{meta.ext}
              </button>
            </>
          )}
          {said && (
            <span className="hint" role="status">
              {said}
            </span>
          )}
        </div>
        {format === 'pdf' ? (
          <iframe className="print-preview" title="Print preview" sandbox="" srcDoc={text} />
        ) : (
          <textarea className="input export-text" readOnly value={text} aria-label={`${meta.label} export`} onFocus={(e) => e.currentTarget.select()} />
        )}
      </div>
    </SidePanel>
  )
}

/** The button that opens the panel. `doc` is built only when it is wanted. */
export function ExportButton({ make, label = 'Export' }: { make: () => ExportDoc; label?: string }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button className="btn" onClick={() => setOpen(true)}>
        {label}
      </button>
      {open && <ExportPanel doc={make()} onClose={() => setOpen(false)} />}
    </>
  )
}
