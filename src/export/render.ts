import type { Block, ExportDoc } from './document'

// Three renderings of the same document.
//
//   markdown    for a repository, a wiki, or anything that understands it
//   plain text  for pasting into eLabFTW, which keeps no markup
//   html        for the browser's own "Save as PDF", laid out for A4
//
// None of them ever emits raw HTML from user text except through escape().

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

// Block text may carry the inline Markdown the editors write: **bold**,
// *italic*, `code`, ==highlight== and [label](target). Markdown passes it
// through; plain text takes it out; print turns it into real markup.
const INLINE = /\*\*([^*]+)\*\*|(?<!\*)\*([^*]+)\*|`([^`]+)`|==([^=]+)==|\[([^\]]*)\]\(([^)\s]+)\)/g

export function inlineToText(s: string): string {
  return s.replace(INLINE, (_m, b, i, c, h, label, href) =>
    b ?? i ?? c ?? h ?? (String(href).startsWith('/') ? String(label) : `${String(label)} (${String(href)})`),
  )
}

/** Already-escaped text in, HTML out, so nothing from a note can inject markup. */
function inlineToHtml(escaped: string): string {
  return escaped.replace(INLINE, (_m, b, i, c, h, label, href) => {
    if (b) return `<strong>${b}</strong>`
    if (i) return `<em>${i}</em>`
    if (c) return `<code>${c}</code>`
    if (h) return `<mark>${h}</mark>`
    // Only a plain http(s) or mailto target becomes a link; anything that
    // could run (javascript:, data:) is printed as the text it is.
    const target = String(href)
    return /^(https?:\/\/|mailto:)/i.test(target) ? `<a href="${target}">${String(label) || target}</a>` : String(label) || target
  })
}

// ------------------------------------------------------------------ markdown

// Backslashes first, so a cell ending in "\" can't swallow the escape of the
// pipe that follows it and split the row.
const mdCell = (s: string) => s.replace(/\\/g, '\\\\').replace(/\|/g, '\\|').replace(/\r?\n/g, ' ')

function markdownBlock(b: Block): string {
  switch (b.kind) {
    case 'heading':
      return `${'#'.repeat(b.level + 1)} ${b.text}`
    case 'para':
      return b.text
    case 'list':
      return b.items.map((i, n) => (b.ordered ? `${n + 1}. ` : i.checked === undefined ? '- ' : `- [${i.checked ? 'x' : ' '}] `) + i.text).join('\n')
    case 'table': {
      const head = `| ${b.columns.map(mdCell).join(' | ')} |\n| ${b.columns.map(() => '---').join(' | ')} |`
      const body = b.rows.map((r) => `| ${b.columns.map((_, i) => mdCell(r[i] ?? '')).join(' | ')} |`).join('\n')
      return `${b.title ? `**${b.title}**\n\n` : ''}${head}\n${body}`
    }
    case 'kv':
      return b.rows.map((r) => `- **${r.label}:** ${r.value}`).join('\n')
    case 'note':
      return `> ${b.tone === 'warning' ? '**⚠ ' : '**'}${b.text}**`.replace(/\n/g, '\n> ')
    case 'rule':
      return '---'
  }
}

export function toMarkdown(doc: ExportDoc): string {
  const head = [`# ${doc.title}`, doc.subtitle ?? '', doc.meta.map((m) => `**${m.label}:** ${m.value}`).join('  \n')].filter(Boolean).join('\n\n')
  return [head, ...doc.blocks.map(markdownBlock)].join('\n\n').replace(/\n{3,}/g, '\n\n').trim() + '\n'
}

// ------------------------------------------------------------------ plain text

/** Pads a table out with spaces so the columns line up wherever it is pasted. */
function textTable(columns: string[], rows: string[][]): string {
  const all = [columns, ...rows.map((r) => columns.map((_, i) => r[i] ?? ''))]
  const w = columns.map((_, i) => Math.max(...all.map((r) => (r[i] ?? '').length)))
  const line = (r: string[]) =>
    r
      .map((c, i) => (c ?? '').padEnd(w[i]))
      .join('  ')
      .trimEnd()
  return [line(columns), w.map((n) => '-'.repeat(n)).join('  '), ...rows.map((r) => line(columns.map((_, i) => r[i] ?? '')))].join('\n')
}

function textBlock(block: Block): string {
  const b = plainBlock(block)
  switch (b.kind) {
    case 'heading':
      return b.level === 1 ? `${b.text.toUpperCase()}\n${'='.repeat(b.text.length)}` : b.text
    case 'para':
      return b.text
    case 'list':
      return b.items.map((i, n) => (b.ordered ? `${n + 1}. ` : i.checked === undefined ? '* ' : `[${i.checked ? 'x' : ' '}] `) + i.text).join('\n')
    case 'table':
      return `${b.title ? `${b.title}\n` : ''}${textTable(b.columns, b.rows)}`
    case 'kv':
      return b.rows.map((r) => `${r.label}: ${r.value}`).join('\n')
    case 'note':
      return `${b.tone === 'warning' ? '! ' : '- '}${b.text}`
    case 'rule':
      return '-'.repeat(40)
  }
}

/** The same block with the inline markup taken out of every piece of text. */
function plainBlock(b: Block): Block {
  switch (b.kind) {
    case 'heading':
      return { ...b, text: inlineToText(b.text) }
    case 'para':
      return { ...b, text: inlineToText(b.text) }
    case 'note':
      return { ...b, text: inlineToText(b.text) }
    case 'list':
      return { ...b, items: b.items.map((i) => ({ ...i, text: inlineToText(i.text) })) }
    case 'table':
      return { ...b, title: b.title ? inlineToText(b.title) : undefined, columns: b.columns.map(inlineToText), rows: b.rows.map((r) => r.map(inlineToText)) }
    case 'kv':
      return { ...b, rows: b.rows.map((r) => ({ label: inlineToText(r.label), value: inlineToText(r.value) })) }
    case 'rule':
      return b
  }
}

export function toPlainText(doc: ExportDoc): string {
  const head = [doc.title.toUpperCase(), '='.repeat(doc.title.length), doc.subtitle ?? '', ...doc.meta.map((m) => `${m.label}: ${inlineToText(m.value)}`)].filter(Boolean).join('\n')
  return [head, ...doc.blocks.map(textBlock)].join('\n\n').replace(/\n{3,}/g, '\n\n').trim() + '\n'
}

// ------------------------------------------------------------------ A4 print

export function htmlBlock(b: Block): string {
  switch (b.kind) {
    case 'heading':
      return `<h${b.level + 1}>${inlineToHtml(esc(b.text))}</h${b.level + 1}>`
    case 'para':
      return `<p>${inlineToHtml(esc(b.text)).replace(/\n/g, '<br>')}</p>`
    case 'list':
      return `<ul class="${b.items.some((i) => i.checked !== undefined) ? 'ticks' : ''}">${b.items
        .map((i) => `<li>${i.checked === undefined ? '' : `<span class="box">${i.checked ? '×' : ''}</span>`}${inlineToHtml(esc(i.text))}</li>`)
        .join('')}</ul>`
    case 'table':
      return `${b.title ? `<p class="tt">${esc(b.title)}</p>` : ''}<table><thead><tr>${b.columns.map((c) => `<th>${inlineToHtml(esc(c))}</th>`).join('')}</tr></thead><tbody>${b.rows
        .map((r) => `<tr>${b.columns.map((_, i) => `<td>${inlineToHtml(esc(r[i] ?? ''))}</td>`).join('')}</tr>`)
        .join('')}</tbody></table>`
    case 'kv':
      return `<dl>${b.rows.map((r) => `<dt>${esc(r.label)}</dt><dd>${esc(r.value)}</dd>`).join('')}</dl>`
    case 'note':
      return `<p class="note ${b.tone ?? 'note'}">${inlineToHtml(esc(b.text))}</p>`
    case 'rule':
      return '<hr>'
  }
}

/** A whole page, ready for the browser's print dialogue. A4 with 18 mm margins. */
export function toPrintHtml(doc: ExportDoc): string {
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>${esc(doc.title)}</title>
<style>
  @page { size: A4; margin: 18mm 16mm; }
  * { box-sizing: border-box; }
  body { font: 11pt/1.45 -apple-system, "Helvetica Neue", Arial, sans-serif; color: #0b0b0b; margin: 0; }
  header { border-bottom: 2px solid #0b0b0b; padding-bottom: 8px; margin-bottom: 14px; }
  h1 { font-size: 20pt; margin: 0 0 2px; letter-spacing: -0.01em; }
  .sub { color: #666; margin: 0; }
  dl.meta { display: grid; grid-template-columns: auto 1fr; gap: 1px 10px; margin: 8px 0 0; font-size: 9.5pt; }
  h2 { font-size: 13pt; margin: 18px 0 6px; border-bottom: 1px solid #0b0b0b; padding-bottom: 2px; }
  h3 { font-size: 11pt; margin: 12px 0 4px; }
  h2, h3 { break-after: avoid; }
  p, ul, table, dl { margin: 0 0 7px; }
  table { border-collapse: collapse; width: 100%; font-size: 9.5pt; break-inside: avoid; }
  th, td { border: 1px solid #bbb; padding: 3px 5px; text-align: left; vertical-align: top; }
  th { background: #f2f2f2; }
  .tt { font-weight: 700; margin-bottom: 3px; }
  dl:not(.meta) { display: grid; grid-template-columns: auto 1fr; gap: 1px 10px; font-size: 10pt; }
  dt { color: #666; }
  dd { margin: 0; font-weight: 600; }
  ul { padding-left: 18px; }
  ul.ticks { list-style: none; padding-left: 0; }
  .box { display: inline-block; width: 11px; height: 11px; border: 1px solid #0b0b0b; margin-right: 7px; text-align: center; line-height: 10px; font-size: 9pt; }
  .note { border-left: 3px solid #0b0b0b; padding: 3px 8px; background: #f6f6f6; break-inside: avoid; }
  .note.warning { border-color: #ff5000; background: #fff4ee; }
  mark { background: #ffe9dd; }
  code { font-family: ui-monospace, Menlo, Consolas, monospace; font-size: 9.5pt; }
  a { color: inherit; }
  hr { border: 0; border-top: 1px solid #ccc; margin: 12px 0; }
  footer { margin-top: 18px; padding-top: 6px; border-top: 1px solid #ccc; color: #888; font-size: 8.5pt; }
</style></head>
<body>
<header>
  <h1>${esc(doc.title)}</h1>
  ${doc.subtitle ? `<p class="sub">${esc(doc.subtitle)}</p>` : ''}
  <dl class="meta">${doc.meta.map((m) => `<dt>${esc(m.label)}</dt><dd>${esc(m.value)}</dd>`).join('')}</dl>
</header>
${doc.blocks.map(htmlBlock).join('\n')}
<footer>${esc(doc.title)} · exported ${esc(new Date().toLocaleString('en-GB'))} · Axolotl</footer>
</body></html>`
}

export const FORMATS = [
  { id: 'markdown', label: 'Markdown', ext: 'md', mime: 'text/markdown' },
  { id: 'text', label: 'Plain text', ext: 'txt', mime: 'text/plain' },
  { id: 'pdf', label: 'PDF (A4)', ext: 'pdf', mime: 'text/html' },
] as const
export type FormatId = (typeof FORMATS)[number]['id']

export function renderAs(doc: ExportDoc, format: FormatId): string {
  return format === 'markdown' ? toMarkdown(doc) : format === 'text' ? toPlainText(doc) : toPrintHtml(doc)
}

/** A filename that sorts and reads well: "pcr-of-pfhsp70-run-2026-11-29.md". */
export function fileName(doc: ExportDoc, ext: string): string {
  const slug = doc.title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
  return `${slug || 'export'}-${new Date().toISOString().slice(0, 10)}.${ext}`
}
