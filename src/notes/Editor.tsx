import { useCallback, useEffect, useRef, useState } from 'react'
import { isMod, shortcut } from '../lib/platform'
import { RichEditor } from './RichEditor'

// The writing surface for notes, and for an experiment's results. It shows
// the text formatted as you type (RichEditor), and can switch to the Markdown
// underneath: a textarea with a bar of buttons that wrap or prefix the
// selection. Either way what is stored is the Markdown subset in RichText,
// never a hidden document model that could be lost.
//
// On the phone the bar sits above the keyboard, the way Apple Notes does it:
// iOS shrinks the visual viewport rather than the page, so the bar is fixed
// to the bottom and lifted by however much of the window the keyboard covers.

function useKeyboardInset(active: boolean): number {
  const [inset, setInset] = useState(0)
  useEffect(() => {
    const vv = typeof window !== 'undefined' ? window.visualViewport : null
    if (!active || !vv) return
    const measure = () => setInset(Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop)))
    measure()
    vv.addEventListener('resize', measure)
    vv.addEventListener('scroll', measure)
    return () => {
      vv.removeEventListener('resize', measure)
      vv.removeEventListener('scroll', measure)
      setInset(0)
    }
  }, [active])
  return active ? inset : 0
}

type Edit =
  /** Wraps the selection, or puts the caret between the two halves. */
  | { kind: 'wrap'; before: string; after: string }
  /** Puts a prefix on every selected line, and takes it off again if it is already there. */
  | { kind: 'line'; prefix: string | ((i: number) => string) }
  /** Drops a block in on lines of its own. */
  | { kind: 'block'; text: string }

export interface Tool {
  label: string
  title: string
  edit: Edit
  /** Keyboard shortcut with the command key: ⌘ on a Mac, Ctrl on Windows. */
  key?: string
}

export const TOOLS: Tool[] = [
  { label: 'H', title: 'Heading', edit: { kind: 'line', prefix: '## ' } },
  { label: 'B', title: 'Bold', key: 'B', edit: { kind: 'wrap', before: '**', after: '**' } },
  { label: 'I', title: 'Italic', key: 'I', edit: { kind: 'wrap', before: '*', after: '*' } },
  { label: '◼', title: 'Highlight', edit: { kind: 'wrap', before: '==', after: '==' } },
  { label: '•', title: 'List', edit: { kind: 'line', prefix: '- ' } },
  { label: '1.', title: 'Numbered list', edit: { kind: 'line', prefix: (i) => `${i + 1}. ` } },
  { label: '☐', title: 'Checklist', edit: { kind: 'line', prefix: '- [ ] ' } },
  { label: '!', title: 'Callout', edit: { kind: 'line', prefix: '> [!warning] ' } },
  { label: '⊞', title: 'Table', edit: { kind: 'block', text: '| Sample | Value |\n| --- | --- |\n|  |  |\n|  |  |' } },
  { label: '—', title: 'Divider', edit: { kind: 'block', text: '---' } },
  { label: '🔗', title: 'Link', key: 'K', edit: { kind: 'wrap', before: '[', after: '](https://)' } },
]

/** What a tool does to the text, worked out without touching the DOM so it can be tested. */
export function applyEdit(text: string, start: number, end: number, edit: Edit): { text: string; start: number; end: number } {
  if (edit.kind === 'wrap') {
    const inner = text.slice(start, end)
    const next = `${text.slice(0, start)}${edit.before}${inner}${edit.after}${text.slice(end)}`
    return inner ? { text: next, start: start + edit.before.length, end: end + edit.before.length } : { text: next, start: start + edit.before.length, end: start + edit.before.length }
  }
  if (edit.kind === 'block') {
    const atLineStart = start === 0 || text[start - 1] === '\n'
    const lead = atLineStart ? '' : '\n'
    const next = `${text.slice(0, start)}${lead}${edit.text}\n${text.slice(end)}`
    const at = start + lead.length + edit.text.length + 1
    return { text: next, start: at, end: at }
  }
  const from = text.lastIndexOf('\n', start - 1) + 1
  const to = text.indexOf('\n', end) === -1 ? text.length : text.indexOf('\n', end)
  const lines = text.slice(from, to).split('\n')
  const prefix = (i: number) => (typeof edit.prefix === 'string' ? edit.prefix : edit.prefix(i))
  const on = lines.every((l, i) => l.startsWith(prefix(i)))
  const next = lines.map((l, i) => (on ? l.slice(prefix(i).length) : prefix(i) + l)).join('\n')
  return { text: `${text.slice(0, from)}${next}${text.slice(to)}`, start: from, end: from + next.length }
}

export function Editor({
  value,
  onChange,
  label,
  placeholder,
  rows = 16,
  id,
  gels = false,
}: {
  value: string
  onChange: (text: string) => void
  label: string
  placeholder?: string
  rows?: number
  id: string
  /** Offer gel and blot blocks (experiment results). */
  gels?: boolean
}) {
  const ref = useRef<HTMLTextAreaElement>(null)
  const [focused, setFocused] = useState(false)
  // Formatted (the default) or the Markdown underneath, for anyone who wants it.
  const [source, setSource] = useState(false)
  const inset = useKeyboardInset(focused)

  const apply = useCallback(
    (edit: Edit) => {
      const el = ref.current
      if (!el) return
      const next = applyEdit(value, el.selectionStart, el.selectionEnd, edit)
      onChange(next.text)
      requestAnimationFrame(() => {
        el.focus()
        el.setSelectionRange(next.start, next.end)
      })
    },
    [onChange, value],
  )

  const toggle = (
    <button type="button" className="linkbtn editor-mode" aria-pressed={source} onClick={() => setSource((p) => !p)} title="Show the Markdown the text is stored as">
      {source ? 'Formatted' : 'Markdown'}
    </button>
  )

  if (!source)
    return (
      <div className={`editor rich-editor${focused ? ' focused' : ''}`}>
        <div className="editor-head">
          <RichEditor
            id={id}
            label={label}
            value={value}
            onChange={onChange}
            placeholder={placeholder}
            gels={gels}
            onFocusChange={setFocused}
            toolbarClass={focused ? 'lifted' : undefined}
            toolbarStyle={inset ? { bottom: inset } : undefined}
          />
        </div>
        <div className="editor-foot">{toggle}</div>
      </div>
    )

  return (
    <div className="editor">
      <div className="editor-head">
        <div className={`toolbar${focused ? ' lifted' : ''}`} style={inset ? { bottom: inset } : undefined} role="toolbar" aria-label="Formatting">
          {TOOLS.map((t) => (
            <button
              key={t.title}
              type="button"
              title={t.key ? `${t.title} (${shortcut(t.key)})` : t.title}
              aria-label={t.title}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => apply(t.edit)}
            >
              {t.label}
            </button>
          ))}
        </div>
        {toggle}
      </div>
      <textarea
        id={id}
        ref={ref}
        className="input editor-area"
        aria-label={label}
        placeholder={placeholder}
        rows={rows}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if (!isMod(e) || e.altKey || e.shiftKey) return
          const tool = TOOLS.find((t) => t.key === e.key.toUpperCase())
          if (!tool) return
          e.preventDefault()
          apply(tool.edit)
        }}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
      />
    </div>
  )
}
