import { Fragment, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { GelView } from '../gels/GelEditor'
import { LANE_COLUMNS, laneRows, parseGelBlock } from '../domain/gels'
import { ladderById } from '../domain/ladders'

// The Markdown subset notes are written in, rendered as React elements (never
// as HTML, so text from a file or another device cannot inject markup):
//
//   # ## ###              headings
//   - / 1. / - [ ]        lists, ordered lists, checkboxes
//   | a | b |             tables, with an optional --- row under the header
//   > [!warning] text     callouts: warning, note, tip
//   ---                   a divider
//   **bold** *italic* `code` ==highlight== [text](/experiments/<id>)
//
// A link whose target starts with "/" stays inside the app; anything else
// opens in a new tab and carries no referrer.

const TONES = { warning: 'Warning', note: 'Note', tip: 'Tip' } as const

/**
 * A link target we are willing to follow: inside the app, or plain http(s)
 * or mailto. Never javascript:, data: or anything else that can run.
 */
export function safeHref(href: string): string | null {
  const value = href.trim()
  if (value.startsWith('/')) return value
  let url: URL
  try {
    // Parsing rather than matching: the URL parser is what the browser will
    // use, so tricks that read as http to a regex and as something else to
    // the browser (newlines inside the scheme, odd encodings) cannot pass.
    url = new URL(value)
  } catch {
    return null
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:' && url.protocol !== 'mailto:') return null
  return url.href
}
export type Tone = keyof typeof TONES

export function inlineText(text: string): ReactNode[] {
  const out: ReactNode[] = []
  const re = /(\*\*[^*]+\*\*|(?<!\*)\*[^*]+\*|`[^`]+`|==[^=]+==|\[[^\]]*\]\([^)\s]+\))/g
  let last = 0
  let m: RegExpExecArray | null
  let k = 0
  while ((m = re.exec(text))) {
    if (m.index > last) out.push(text.slice(last, m.index))
    const t = m[0]
    if (t.startsWith('**')) out.push(<strong key={k++}>{t.slice(2, -2)}</strong>)
    else if (t.startsWith('`')) out.push(<code key={k++}>{t.slice(1, -1)}</code>)
    else if (t.startsWith('==')) out.push(<mark key={k++}>{t.slice(2, -2)}</mark>)
    else if (t.startsWith('[')) {
      const cut = t.indexOf('](')
      const label = t.slice(1, cut)
      const href = t.slice(cut + 2, -1)
      const safe = safeHref(href)
      out.push(
        href.startsWith('/') ? (
          <Link key={k++} to={href}>
            {label || href}
          </Link>
        ) : safe ? (
          <a key={k++} href={safe} target="_blank" rel="noreferrer noopener">
            {label || href}
          </a>
        ) : (
          // Anything else — javascript:, data:, a scheme we don't know — is
          // shown as the text it is. A note can arrive from the folder or
          // from another device, so it is never trusted to name a link.
          <span key={k++}>{label || href}</span>
        ),
      )
    } else out.push(<em key={k++}>{t.slice(1, -1)}</em>)
    last = m.index + t.length
  }
  if (last < text.length) out.push(text.slice(last))
  return out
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

/** The lines of a ``` block starting at `i`, and where reading carries on. */
function readFence(lines: string[], i: number): { lang: string; body: string; next: number } {
  const lang = FENCE.exec(lines[i])?.[1] ?? ''
  const body: string[] = []
  let j = i + 1
  while (j < lines.length && !FENCE_END.test(lines[j])) body.push(lines[j++])
  return { lang, body: body.join('\n'), next: j + 1 }
}

const cells = (line: string) =>
  line
    .replace(ROW, '$1')
    .split('|')
    .map((c) => c.trim())

/** Notes, and anything else written in the same editor. */
export function RichText({ text }: { text: string }) {
  const lines = text.replace(/\r\n/g, '\n').split('\n')
  const blocks: ReactNode[] = []
  let i = 0
  let k = 0

  while (i < lines.length) {
    const line = lines[i]
    if (!line.trim()) {
      i++
      continue
    }

    if (FENCE.test(line)) {
      const f = readFence(lines, i)
      blocks.push(
        f.lang === 'gel' ? (
          <GelView key={k++} gel={parseGelBlock(f.body)} />
        ) : (
          <pre key={k++}>
            <code>{f.body}</code>
          </pre>
        ),
      )
      i = f.next
      continue
    }

    if (DIVIDER.test(line)) {
      blocks.push(<hr key={k++} />)
      i++
      continue
    }

    const h = HEADING.exec(line)
    if (h) {
      const Tag = (['h2', 'h3', 'h4'] as const)[h[1].length - 1]
      blocks.push(<Tag key={k++}>{inlineText(h[2])}</Tag>)
      i++
      continue
    }

    if (QUOTE.test(line)) {
      const body: string[] = []
      while (i < lines.length && QUOTE.test(lines[i])) body.push(lines[i++].replace(QUOTE, ''))
      const first = body[0] ?? ''
      const c = CALLOUT.exec(first)
      const tone = (c?.[1].toLowerCase() ?? 'note') as Tone
      if (c) body[0] = first.replace(CALLOUT, '')
      blocks.push(
        <aside key={k++} className={`callout callout-${tone}`}>
          <b className="eyebrow">{TONES[tone]}</b>
          <div>
            {body
              .filter((l, j) => l.trim() || j > 0)
              .map((l, j) => (
                <Fragment key={j}>
                  {j > 0 && <br />}
                  {inlineText(l)}
                </Fragment>
              ))}
          </div>
        </aside>,
      )
      continue
    }

    if (ROW.test(line)) {
      const rows: string[][] = []
      while (i < lines.length && ROW.test(lines[i])) {
        const r = cells(lines[i++])
        if (!r.every((c) => /^:?-{2,}:?$/.test(c))) rows.push(r)
      }
      const [head, ...rest] = rows
      blocks.push(
        <div className="table-wrap" key={k++}>
          <table className="tbl">
            <thead>
              <tr>
                {head.map((c, j) => (
                  <th key={j}>{inlineText(c)}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rest.map((r, j) => (
                <tr key={j}>
                  {head.map((_, c) => (
                    <td key={c}>{inlineText(r[c] ?? '')}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>,
      )
      continue
    }

    if (CHECK.test(line)) {
      const items: { done: boolean; text: string }[] = []
      while (i < lines.length && CHECK.test(lines[i])) {
        const done = (CHECK.exec(lines[i])?.[1] ?? ' ').toLowerCase() === 'x'
        items.push({ done, text: lines[i++].replace(CHECK, '') })
      }
      blocks.push(
        <ul className="checklist" key={k++}>
          {items.map((it, j) => (
            <li key={j} className={it.done ? 'done' : undefined}>
              <span className={`box${it.done ? ' ticked' : ''}`} aria-hidden="true" />
              {inlineText(it.text)}
            </li>
          ))}
        </ul>,
      )
      continue
    }

    if (BULLET.test(line) || NUMBERED.test(line)) {
      const re = BULLET.test(line) ? BULLET : NUMBERED
      const items: string[] = []
      while (i < lines.length && re.test(lines[i]) && !CHECK.test(lines[i])) items.push(lines[i++].replace(re, ''))
      const Tag = re === BULLET ? 'ul' : 'ol'
      blocks.push(
        <Tag key={k++}>
          {items.map((it, j) => (
            <li key={j}>{inlineText(it)}</li>
          ))}
        </Tag>,
      )
      continue
    }

    const para: string[] = []
    const plain = (l: string) => l.trim() && !FENCE.test(l) && !HEADING.test(l) && !BULLET.test(l) && !NUMBERED.test(l) && !QUOTE.test(l) && !ROW.test(l) && !DIVIDER.test(l)
    while (i < lines.length && plain(lines[i])) para.push(lines[i++])
    blocks.push(
      <p key={k++}>
        {para.map((p, j) => (
          <Fragment key={j}>
            {j > 0 && <br />}
            {inlineText(p)}
          </Fragment>
        ))}
      </p>,
    )
  }

  return <div className="md rich">{blocks}</div>
}

/** The same text with the markup taken out, for copying into an eLN. */
export function plainText(text: string): string {
  const lines = text.replace(/\r\n/g, '\n').split('\n')
  const flat: string[] = []
  for (let i = 0; i < lines.length; ) {
    if (!FENCE.test(lines[i])) {
      flat.push(lines[i++])
      continue
    }
    const f = readFence(lines, i)
    i = f.next
    if (f.lang !== 'gel') {
      flat.push(...f.body.split('\n'))
      continue
    }
    const g = parseGelBlock(f.body)
    const ladder = ladderById(g.ladderId)
    flat.push(`${g.kind === 'western' ? 'WESTERN BLOT' : 'AGAROSE GEL'}${g.percent ? ` ${g.percent}` : ''}${ladder ? ` · ladder ${ladder.name}` : ''}`)
    flat.push(LANE_COLUMNS.join('\t'))
    for (const r of laneRows(g, ladder?.name)) flat.push(r.join('\t').replace(/\t+$/, ''))
  }
  return flat
    .map((l) => {
      if (DIVIDER.test(l)) return '----'
      let out = l
        .replace(HEADING, (_, h: string, t: string) => (h.length === 1 ? t.toUpperCase() : t))
        .replace(QUOTE, '')
        .replace(CALLOUT, (m) => `${m.replace(/\[!|\]\s*/g, '').toUpperCase()}: `)
        .replace(CHECK, (_, c: string) => (c.trim() ? '[x] ' : '[ ] '))
      out = out.replace(/\*\*([^*]+)\*\*/g, '$1').replace(/(?<!\*)\*([^*]+)\*/g, '$1').replace(/`([^`]+)`/g, '$1').replace(/==([^=]+)==/g, '$1')
      return out.replace(/\[([^\]]*)\]\(([^)\s]+)\)/g, (_, label: string, href: string) => (href.startsWith('/') ? label : `${label} (${href})`))
    })
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}
