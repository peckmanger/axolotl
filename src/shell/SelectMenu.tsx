import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'

// V2.9.0: the app's own menu wherever a list is chosen from.
//
// A native <select> opens the operating system's menu, which on the Mac is
// grey, rounded and nothing like the rest of Axolotl, and on Windows is
// worse. Rather than rewrite fifty-odd selects, this listens for a click on
// any of them and opens our own menu in its place. The <select> is still the
// real control: it keeps the value, the label, the keyboard and the form, so
// nothing here changes what the app does if this is switched off.

interface Choice {
  value: string
  label: string
  disabled: boolean
  group: string | null
}

interface Open {
  el: HTMLSelectElement
  choices: Choice[]
  index: number
  rect: DOMRect
}

/** Sets a value on a React-controlled <select> so React notices. */
function setValue(el: HTMLSelectElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')?.set
  if (setter) setter.call(el, value)
  else el.value = value
  el.dispatchEvent(new Event('input', { bubbles: true }))
  el.dispatchEvent(new Event('change', { bubbles: true }))
}

function choicesOf(el: HTMLSelectElement): Choice[] {
  return [...el.options].map((o) => ({
    value: o.value,
    label: o.label || o.textContent || o.value,
    disabled: o.disabled,
    group: o.parentElement instanceof HTMLOptGroupElement ? o.parentElement.label : null,
  }))
}

export function SelectMenus() {
  const [open, setOpen] = useState<Open | null>(null)
  const box = useRef<HTMLDivElement>(null)
  const chosen = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    const down = (e: PointerEvent) => {
      // Touch and pen keep the system's own picker: on a phone it is the better one.
      if (e.pointerType !== 'mouse' || e.button !== 0) return
      const el = (e.target as Element | null)?.closest('select')
      if (!(el instanceof HTMLSelectElement) || el.disabled || el.multiple || el.size > 1) return
      if (el.dataset.nativeMenu === 'true') return
      // Stop here: React flushes this click's state change before the event
      // has finished travelling, so the menu's own "click away" listener would
      // otherwise see this very event and shut it again.
      e.preventDefault()
      e.stopPropagation()
      const choices = choicesOf(el)
      setOpen({ el, choices, index: Math.max(0, el.selectedIndex), rect: el.getBoundingClientRect() })
    }
    // Capture, so a label or a wrapper cannot swallow it first.
    document.addEventListener('pointerdown', down, true)
    return () => document.removeEventListener('pointerdown', down, true)
  }, [])

  useEffect(() => {
    if (!open) return
    chosen.current?.scrollIntoView({ block: 'nearest' })
    const away = (e: PointerEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(null)
    }
    const key = (e: KeyboardEvent) => {
      const step = (by: number) => {
        e.preventDefault()
        setOpen((o) => {
          if (!o) return o
          let i = o.index
          for (let n = 0; n < o.choices.length; n++) {
            i = (i + by + o.choices.length) % o.choices.length
            if (!o.choices[i].disabled) break
          }
          return { ...o, index: i }
        })
      }
      if (e.key === 'Escape') (e.preventDefault(), setOpen(null), open.el.focus())
      else if (e.key === 'ArrowDown') step(1)
      else if (e.key === 'ArrowUp') step(-1)
      else if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault()
        choose(open.choices[open.index])
      }
    }
    const shut = () => setOpen(null)
    // Not at once: opening the menu moves the focus, and the browser's own
    // scroll-into-view would otherwise close it in the same breath.
    const armed = setTimeout(() => {
      window.addEventListener('resize', shut)
      window.addEventListener('scroll', shut, true)
    }, 120)
    document.addEventListener('pointerdown', away)
    document.addEventListener('keydown', key)
    return () => {
      clearTimeout(armed)
      document.removeEventListener('pointerdown', away)
      document.removeEventListener('keydown', key)
      window.removeEventListener('resize', shut)
      window.removeEventListener('scroll', shut, true)
    }
  })

  const choose = (c: Choice) => {
    if (!open || c.disabled) return
    setValue(open.el, c.value)
    setOpen(null)
    open.el.focus()
  }

  if (!open) return null
  const { rect } = open
  const below = window.innerHeight - rect.bottom
  const upwards = below < 220 && rect.top > below
  const style: React.CSSProperties = {
    position: 'fixed',
    left: Math.min(rect.left, window.innerWidth - Math.max(rect.width, 180) - 8),
    minWidth: Math.max(rect.width, 180),
    maxWidth: Math.min(380, window.innerWidth - 16),
    maxHeight: Math.min(320, (upwards ? rect.top : below) - 10),
    ...(upwards ? { bottom: window.innerHeight - rect.top + 2 } : { top: rect.bottom + 2 }),
  }
  let group: string | null = null
  return createPortal(
    <div className="appselect" ref={box} style={style} role="listbox" aria-label={open.el.getAttribute('aria-label') ?? 'Choose'}>
      {open.choices.map((c, i) => {
        const head = c.group && c.group !== group ? <div className="appselect-group">{(group = c.group)}</div> : null
        group = c.group
        return (
          <div key={`${c.value}-${i}`}>
            {head}
            <button
              type="button"
              ref={i === open.index ? chosen : undefined}
              className={`appselect-item${i === open.index ? ' on' : ''}${c.value === open.el.value ? ' now' : ''}`}
              role="option"
              aria-selected={c.value === open.el.value}
              disabled={c.disabled}
              onPointerEnter={() => setOpen((o) => (o ? { ...o, index: i } : o))}
              onClick={() => choose(c)}
            >
              <span className="appselect-tick" aria-hidden="true">
                {c.value === open.el.value ? '✓' : ''}
              </span>
              <span>{c.label}</span>
            </button>
          </div>
        )
      })}
    </div>,
    document.body,
  )
}
