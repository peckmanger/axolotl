import { createContext, useContext, useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import {
  allCommands,
  counterNumbers,
  hashQuery,
  HASH_KINDS,
  insertAtHash,
  matchCommands,
  nextNumber,
  splitTokens,
  timeValue,
  tokenKind,
  tokenLabel,
  tokenText,
  type HashCommand,
} from '../domain/hashCommands'

// A text field that understands "#": type # and a menu of commands opens
// under the field, filtered as you keep typing. Arrow keys move, Enter or Tab
// picks, Escape closes. Counters then offer the next number or one already
// used in the protocol; times and values ask for the number.

/** All the text of the protocol being edited, so counters can number through it. */
const HashScope = createContext<() => string[]>(() => [])
export const HashScopeProvider = HashScope.Provider

/** Re-reads the command list when Settings changes it. */
export function useCommands(): HashCommand[] {
  const [list, setList] = useState(allCommands)
  useEffect(() => {
    const again = () => setList(allCommands())
    window.addEventListener('axolotl-hash-commands', again)
    window.addEventListener('storage', again)
    return () => {
      window.removeEventListener('axolotl-hash-commands', again)
      window.removeEventListener('storage', again)
    }
  }, [])
  return list
}

type Props = {
  value: string
  onChange: (v: string) => void
  multiline?: boolean
  rows?: number
  id?: string
  className?: string
  placeholder?: string
  'aria-label'?: string
  onKeyDown?: (e: KeyboardEvent<HTMLTextAreaElement | HTMLInputElement>) => void
  inputRef?: (el: HTMLTextAreaElement | HTMLInputElement | null) => void
}

interface Option {
  key: string
  label: ReactNode
  hint?: string
  pick: () => void
}

export function HashInput({ value, onChange, multiline = true, rows = 3, id, className = 'input', placeholder, onKeyDown, inputRef, ...rest }: Props) {
  const scope = useContext(HashScope)
  const commands = useCommands()
  const ref = useRef<HTMLTextAreaElement | HTMLInputElement | null>(null)
  const [q, setQ] = useState<{ query: string; start: number; caret: number } | null>(null)
  const [sub, setSub] = useState<HashCommand | null>(null)
  const [active, setActive] = useState(0)
  const [typed, setTyped] = useState('')
  const [day, setDay] = useState(0)

  const close = () => {
    setQ(null)
    setSub(null)
    setActive(0)
    setTyped('')
    setDay(0)
  }

  const look = (text: string, caret: number) => {
    if (sub) return
    const h = hashQuery(text, caret)
    setQ(h ? { ...h, caret } : null)
    setActive(0)
  }

  const insert = (piece: string) => {
    if (!q) return
    // A space after it, as Notion does, unless one is already there.
    const after = value.slice(q.caret, q.caret + 1)
    const next = insertAtHash(value, q.start, q.caret, after && /\s/.test(after) ? piece : `${piece} `)
    onChange(next.text)
    close()
    requestAnimationFrame(() => {
      const el = ref.current
      if (!el) return
      el.focus()
      el.setSelectionRange(next.caret, next.caret)
    })
  }

  const choose = (cmd: HashCommand) => {
    if (cmd.kind === 'snippet') return insert(cmd.text ?? '')
    setSub(cmd)
    setActive(0)
    setTyped(cmd.kind === 'time' ? '09:00' : '')
  }

  // What the menu lists right now.
  let options: Option[] = []
  if (q && !sub)
    options = matchCommands(q.query, commands)
      .slice(0, 8)
      .map((c) => ({
        key: c.name,
        label: (
          <>
            <b>#{c.name}</b> <span className="hash-kind">{HASH_KINDS.find((k) => k.id === c.kind)?.label}</span>
          </>
        ),
        hint: c.description,
        pick: () => choose(c),
      }))
  else if (q && sub?.kind === 'counter') {
    const texts = scope()
    const n = nextNumber(texts, sub.name)
    const used = counterNumbers(texts, sub.name)
    options = [
      { key: 'new', label: <><b>New</b> {sub.name} {n}</>, hint: 'Next number in this protocol', pick: () => insert(tokenText(sub.name, String(n))) },
      ...used.map((v) => ({ key: v, label: <>{sub.name} {v}</>, hint: 'Already in this protocol', pick: () => insert(tokenText(sub.name, v)) })),
    ]
  }

  const open = !!q && (options.length > 0 || sub?.kind === 'time' || sub?.kind === 'value')

  const keys = (e: KeyboardEvent<HTMLTextAreaElement | HTMLInputElement>) => {
    if (open && options.length) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault()
        setActive((a) => (a + (e.key === 'ArrowDown' ? 1 : options.length - 1)) % options.length)
        return
      }
      if (e.key === 'Enter' || e.key === 'Tab') {
        e.preventDefault()
        options[Math.min(active, options.length - 1)]?.pick()
        return
      }
    }
    if (open && e.key === 'Escape') {
      e.preventDefault()
      close()
      return
    }
    onKeyDown?.(e)
  }

  const common = {
    id,
    className,
    placeholder,
    value,
    'aria-autocomplete': 'list' as const,
    'aria-expanded': open,
    ...rest,
    ref: (el: HTMLTextAreaElement | HTMLInputElement | null) => {
      ref.current = el
      inputRef?.(el)
    },
    onChange: (e: { target: HTMLTextAreaElement | HTMLInputElement }) => {
      onChange(e.target.value)
      look(e.target.value, e.target.selectionStart ?? e.target.value.length)
    },
    onKeyDown: keys,
    onBlur: () => setTimeout(() => !ref.current?.parentElement?.contains(document.activeElement) && close(), 120),
  }

  const submitTyped = () => {
    if (!sub || !typed.trim()) return
    if (sub.kind === 'time') {
      const m = /^(\d{1,2}):?(\d{2})$/.exec(typed.trim())
      if (!m) return
      insert(tokenText(sub.name, timeValue({ dayOffset: day, hhmm: `${m[1].padStart(2, '0')}:${m[2]}` })))
    } else insert(tokenText(sub.name, `${typed.trim()}${sub.unit ? ` ${sub.unit}` : ''}`))
  }

  const hasTokens = /\{\{[A-Za-z]/.test(value)
  return (
    <div className="hash-wrap">
      {multiline ? <textarea rows={rows} {...common} ref={common.ref as (el: HTMLTextAreaElement | null) => void} /> : <input {...common} ref={common.ref as (el: HTMLInputElement | null) => void} />}
      {open && (
        <div className="hash-menu" role="listbox" aria-label={sub ? `#${sub.name}` : 'Commands'} onMouseDown={(e) => (e.target as HTMLElement).tagName !== 'INPUT' && (e.target as HTMLElement).tagName !== 'SELECT' && e.preventDefault()}>
          {sub && <div className="hash-head eyebrow">#{sub.name}</div>}
          {options.map((o, i) => (
            <button key={o.key} type="button" role="option" aria-selected={i === active} className={i === active ? 'on' : ''} onMouseEnter={() => setActive(i)} onClick={o.pick}>
              <span>{o.label}</span>
              {o.hint && <small>{o.hint}</small>}
            </button>
          ))}
          {sub && (sub.kind === 'time' || sub.kind === 'value') && (
            <form
              className="hash-ask"
              onSubmit={(e) => {
                e.preventDefault()
                submitTyped()
              }}
            >
              <input
                autoFocus
                className="input sm num"
                aria-label={sub.kind === 'time' ? 'Time' : `${sub.name}${sub.unit ? ` in ${sub.unit}` : ''}`}
                type={sub.kind === 'time' ? 'time' : 'text'}
                value={typed}
                placeholder={sub.kind === 'value' ? sub.unit : undefined}
                onChange={(e) => setTyped(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') {
                    close()
                    ref.current?.focus()
                  }
                }}
              />
              {sub.kind === 'value' && sub.unit && <span className="muted">{sub.unit}</span>}
              {sub.kind === 'time' && (
                <select className="input sm" aria-label="Which day" value={day} onChange={(e) => setDay(Number(e.target.value))}>
                  <option value={0}>Same day</option>
                  <option value={1}>Next day</option>
                  <option value={2}>2 days later</option>
                  <option value={3}>3 days later</option>
                </select>
              )}
              <button className="btn sm primary" type="submit">
                Insert
              </button>
            </form>
          )}
        </div>
      )}
      {hasTokens && multiline && rows > 1 && (
        <div className="hash-preview" aria-hidden="true">
          <TokenText text={value} />
        </div>
      )}
    </div>
  )
}

/** Text with its tokens shown as small coloured chips. */
export function TokenText({ text }: { text: string }) {
  const commands = useCommands()
  return (
    <>
      {splitTokens(text).map((s, i) =>
        typeof s === 'string' ? (
          s
        ) : (
          <span key={i} className={`htok htok-${tokenKind(s.name, commands)}`} title={`#${s.name}`}>
            {tokenLabel(s, commands)}
          </span>
        ),
      )}
    </>
  )
}
