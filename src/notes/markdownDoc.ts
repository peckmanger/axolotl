// Markdown ↔ editor document, for the rich-text editor.
//
// What is stored never changes: the Markdown subset RichText reads (headings,
// lists, checkboxes, tables, callouts, dividers, **bold** *italic* `code`
// ==highlight== [links](…), and ```gel blocks). The editor shows it formatted
// and turns it back into the same Markdown on every change, so a note written
// in the old editor, in the folder, or on another device opens as it was.
//
// Both directions are plain functions over ProseMirror's JSON so they can be
// tested without a browser.

export interface PMNode {
  type: string
  attrs?: Record<string, unknown>
  content?: PMNode[]
  text?: string
  marks?: { type: string; attrs?: Record<string, unknown> }[]
}

const HEADING = /^(#{1,3})\s+(.*)$/
const BULLET = /^\s*[-*•]\s+/
const NUMBERED = /^\s*\d+[.)]\s+/
const CHECK = /^\s*[-*]\s+\[([ xX])\]\s+/
const QUOTE = /^>\s?/
const CALLOUT = /^\[!(warning|note|tip)\]\s*/i
const ROW = /^\s*\|(.*)\|\s*$/
const DIVIDER = /^\s*(---+|\*\*\*+)\s*$/
const FENCE = /^\s*```\s*([A-Za-z]*)\s*$/
const FENCE_END = /^\s*```\s*$/

// ------------------------------------------------------------------ in

const INLINE = /(\*\*[^*]+\*\*|(?<!\*)\*[^*]+\*|`[^`]+`|==[^=]+==|\[[^\]]*\]\([^)\s]+\))/g

/** One line of Markdown as text nodes with marks. */
export function inlineNodes(text: string): PMNode[] {
  const out: PMNode[] = []
  const push = (t: string, marks?: PMNode['marks']) => t && out.push(marks?.length ? { type: 'text', text: t, marks } : { type: 'text', text: t })
  let last = 0
  for (const m of text.matchAll(INLINE)) {
    const at = m.index ?? 0
    push(text.slice(last, at))
    const t = m[0]
    if (t.startsWith('**')) push(t.slice(2, -2), [{ type: 'bold' }])
    else if (t.startsWith('`')) push(t.slice(1, -1), [{ type: 'code' }])
    else if (t.startsWith('==')) push(t.slice(2, -2), [{ type: 'highlight' }])
    else if (t.startsWith('[')) {
      const cut = t.indexOf('](')
      const label = t.slice(1, cut)
      const href = t.slice(cut + 2, -1)
      push(label || href, [{ type: 'link', attrs: { href } }])
    } else push(t.slice(1, -1), [{ type: 'italic' }])
    last = at + t.length
  }
  push(text.slice(last))
  return out
}

/** Several lines in one block, with line breaks between them. */
function linesNodes(lines: string[]): PMNode[] {
  const out: PMNode[] = []
  lines.forEach((l, i) => {
    if (i > 0) out.push({ type: 'hardBreak' })
    out.push(...inlineNodes(l))
  })
  return out
}

const para = (nodes: PMNode[]): PMNode => (nodes.length ? { type: 'paragraph', content: nodes } : { type: 'paragraph' })

const cells = (line: string) =>
  line
    .replace(ROW, '$1')
    .split('|')
    .map((c) => c.trim())

export function mdToDoc(md: string): PMNode {
  const lines = md.replace(/\r\n/g, '\n').split('\n')
  const blocks: PMNode[] = []
  let i = 0
  while (i < lines.length) {
    const line = lines[i]
    if (!line.trim()) {
      i++
      continue
    }
    const fence = FENCE.exec(line)
    if (fence) {
      const body: string[] = []
      i++
      while (i < lines.length && !FENCE_END.test(lines[i])) body.push(lines[i++])
      i++
      const text = body.join('\n')
      if (fence[1] === 'gel') blocks.push({ type: 'gel', attrs: { data: text } })
      else blocks.push(text ? { type: 'codeBlock', content: [{ type: 'text', text }] } : { type: 'codeBlock' })
      continue
    }
    if (DIVIDER.test(line)) {
      blocks.push({ type: 'horizontalRule' })
      i++
      continue
    }
    const h = HEADING.exec(line)
    if (h) {
      const nodes = inlineNodes(h[2])
      blocks.push({ type: 'heading', attrs: { level: h[1].length }, ...(nodes.length ? { content: nodes } : {}) })
      i++
      continue
    }
    if (QUOTE.test(line)) {
      const body: string[] = []
      while (i < lines.length && QUOTE.test(lines[i])) body.push(lines[i++].replace(QUOTE, ''))
      const c = CALLOUT.exec(body[0] ?? '')
      if (c) body[0] = body[0].replace(CALLOUT, '')
      const nodes = linesNodes(body[0] === '' && body.length > 1 ? body.slice(1) : body)
      blocks.push({ type: 'callout', attrs: { tone: (c?.[1] ?? 'note').toLowerCase() }, ...(nodes.length ? { content: nodes } : {}) })
      continue
    }
    if (ROW.test(line)) {
      const rows: string[][] = []
      while (i < lines.length && ROW.test(lines[i])) {
        const r = cells(lines[i++])
        if (!r.every((c) => /^:?-{2,}:?$/.test(c))) rows.push(r)
      }
      const width = Math.max(...rows.map((r) => r.length))
      blocks.push({
        type: 'table',
        content: rows.map((r, ri) => ({
          type: 'tableRow',
          content: Array.from({ length: width }, (_, ci) => ({ type: ri === 0 ? 'tableHeader' : 'tableCell', content: [para(inlineNodes(r[ci] ?? ''))] })),
        })),
      })
      continue
    }
    if (CHECK.test(line)) {
      const items: PMNode[] = []
      while (i < lines.length && CHECK.test(lines[i])) {
        const checked = (CHECK.exec(lines[i])?.[1] ?? ' ').toLowerCase() === 'x'
        items.push({ type: 'taskItem', attrs: { checked }, content: [para(inlineNodes(lines[i++].replace(CHECK, '')))] })
      }
      blocks.push({ type: 'taskList', content: items })
      continue
    }
    if (BULLET.test(line) || NUMBERED.test(line)) {
      const re = BULLET.test(line) ? BULLET : NUMBERED
      const items: PMNode[] = []
      while (i < lines.length && re.test(lines[i]) && !CHECK.test(lines[i])) items.push({ type: 'listItem', content: [para(inlineNodes(lines[i++].replace(re, '')))] })
      blocks.push(re === BULLET ? { type: 'bulletList', content: items } : { type: 'orderedList', attrs: { start: 1 }, content: items })
      continue
    }
    const body: string[] = []
    const plain = (l: string) => l.trim() && !FENCE.test(l) && !HEADING.test(l) && !BULLET.test(l) && !NUMBERED.test(l) && !QUOTE.test(l) && !ROW.test(l) && !DIVIDER.test(l)
    while (i < lines.length && plain(lines[i])) body.push(lines[i++])
    blocks.push(para(linesNodes(body)))
  }
  return { type: 'doc', content: blocks.length ? blocks : [{ type: 'paragraph' }] }
}

// ------------------------------------------------------------------ out

/** Text nodes back to Markdown, one mark at a time from the inside out. */
export function inlineMd(nodes: PMNode[] | undefined, breaks = '\n'): string {
  if (!nodes) return ''
  return nodes
    .map((n) => {
      if (n.type === 'hardBreak') return breaks
      if (n.type !== 'text') return inlineMd(n.content, breaks)
      let t = n.text ?? ''
      if (!t) return ''
      const marks = new Set((n.marks ?? []).map((m) => m.type))
      if (marks.has('code')) return `\`${t.replace(/`/g, "'")}\``
      // Keep spaces outside the markers, where Markdown wants them.
      const lead = /^\s*/.exec(t)![0]
      const trail = /\s*$/.exec(t)![0]
      let core = t.slice(lead.length, t.length - trail.length)
      if (!core) return t
      if (marks.has('highlight')) core = `==${core}==`
      if (marks.has('italic')) core = `*${core}*`
      if (marks.has('bold')) core = `**${core}**`
      const link = n.marks?.find((m) => m.type === 'link')
      if (link) core = `[${core}](${String(link.attrs?.href ?? '')})`
      t = `${lead}${core}${trail}`
      return t
    })
    .join('')
}

/** A list item's text: its paragraphs on one line, nested lists flattened after it. */
function itemLines(item: PMNode, prefix: (i: number) => string, out: string[], counter: { n: number }) {
  const paras = (item.content ?? []).filter((c) => c.type === 'paragraph' || c.type === 'heading')
  out.push(prefix(counter.n++) + paras.map((p) => inlineMd(p.content, ' ')).join(' '))
  for (const nested of (item.content ?? []).filter((c) => c.type !== 'paragraph' && c.type !== 'heading')) out.push(...blockMd(nested).split('\n'))
}

function blockMd(n: PMNode): string {
  switch (n.type) {
    case 'paragraph':
      return inlineMd(n.content)
    case 'heading': {
      const level = Math.min(3, Math.max(1, Number(n.attrs?.level ?? 2)))
      return `${'#'.repeat(level)} ${inlineMd(n.content, ' ')}`
    }
    case 'bulletList':
    case 'orderedList':
    case 'taskList': {
      const out: string[] = []
      const counter = { n: Number(n.attrs?.start ?? 1) || 1 }
      for (const item of n.content ?? []) {
        const prefix =
          n.type === 'bulletList' ? () => '- ' : n.type === 'orderedList' ? (i: number) => `${i}. ` : () => (item.attrs?.checked ? '- [x] ' : '- [ ] ')
        itemLines(item, prefix, out, counter)
      }
      return out.join('\n')
    }
    case 'callout':
    case 'blockquote': {
      const tone = String(n.attrs?.tone ?? 'note')
      const text = n.type === 'callout' ? inlineMd(n.content) : (n.content ?? []).map((c) => blockMd(c)).join('\n')
      const lines = text.split('\n')
      return lines.map((l, i) => (i === 0 ? `> [!${tone}] ${l}` : `> ${l}`).trimEnd()).join('\n')
    }
    case 'table': {
      const rows = (n.content ?? []).map((r) => (r.content ?? []).map((c) => (c.content ?? []).map((p) => inlineMd(p.content, ' ')).join(' ').replace(/\|/g, '/').trim()))
      if (!rows.length) return ''
      const width = Math.max(...rows.map((r) => r.length))
      const line = (r: string[]) => `| ${Array.from({ length: width }, (_, i) => r[i] || ' ').join(' | ')} |`
      return [line(rows[0]), `| ${Array.from({ length: width }, () => '---').join(' | ')} |`, ...rows.slice(1).map(line)].join('\n')
    }
    case 'horizontalRule':
      return '---'
    case 'codeBlock':
      return `\`\`\`\n${inlineMd(n.content)}\n\`\`\``
    case 'gel':
      return `\`\`\`gel\n${String(n.attrs?.data ?? '{}')}\n\`\`\``
    default:
      return (n.content ?? []).map(blockMd).join('\n\n')
  }
}

export function docToMd(doc: PMNode): string {
  return (doc.content ?? [])
    .map(blockMd)
    .filter((b, i, all) => b.trim() || (i > 0 && i < all.length - 1))
    .join('\n\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}
