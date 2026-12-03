import { useState, type ReactNode } from 'react'

/**
 * A text box that suggests as you type: arrow keys move, Enter picks, Esc
 * closes. The text stays yours if you pick nothing, so a name that is not in
 * the list is still accepted as typed.
 */
export function Suggest<T>({
  id,
  value,
  onText,
  options,
  keyOf,
  render,
  onPick,
  placeholder,
  className = 'input',
  label,
}: {
  id: string
  value: string
  onText: (text: string) => void
  options: T[]
  keyOf: (o: T) => string
  render: (o: T) => { title: string; detail?: string; end?: ReactNode }
  onPick: (o: T) => void
  placeholder?: string
  className?: string
  /** Accessible name when the box has no <label for>. */
  label?: string
}) {
  const [open, setOpen] = useState(false)
  const [at, setAt] = useState(0)
  const show = open && options.length > 0
  const pick = (o: T) => {
    onPick(o)
    setOpen(false)
  }
  return (
    <div className="picker">
      <input
        id={id}
        className={className}
        value={value}
        placeholder={placeholder}
        autoComplete="off"
        role="combobox"
        aria-label={label}
        aria-expanded={show}
        aria-controls={`${id}-list`}
        aria-autocomplete="list"
        onChange={(e) => {
          onText(e.target.value)
          setOpen(true)
          setAt(0)
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        onKeyDown={(e) => {
          if (!show) return
          if (e.key === 'ArrowDown') {
            e.preventDefault()
            setAt((i) => Math.min(i + 1, options.length - 1))
          } else if (e.key === 'ArrowUp') {
            e.preventDefault()
            setAt((i) => Math.max(i - 1, 0))
          } else if (e.key === 'Enter') {
            e.preventDefault()
            pick(options[Math.min(at, options.length - 1)])
          } else if (e.key === 'Escape') {
            setOpen(false)
          }
        }}
      />
      {show && (
        <ul className="picker-list" id={`${id}-list`} role="listbox">
          {options.map((o, i) => {
            const r = render(o)
            return (
              <li key={keyOf(o)} role="presentation" className={i === at ? 'on' : undefined}>
                <button type="button" role="option" aria-selected={i === at} tabIndex={-1} onMouseDown={(e) => e.preventDefault()} onClick={() => pick(o)}>
                  <span className="grow">
                    <span className="strong">{r.title}</span>
                    {r.detail && <small className="block">{r.detail}</small>}
                  </span>
                  {r.end}
                </button>
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}
