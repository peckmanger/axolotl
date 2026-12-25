import { useEffect, useRef, useState, type ReactNode } from 'react'

/** A small panel under a button, closed by a click anywhere else or Escape. */
export function Drop({ name, children, className = 'btn sm', disabled }: { name: string; children: (close: () => void) => ReactNode; className?: string; disabled?: boolean }) {
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const out = (e: PointerEvent) => !box.current?.contains(e.target as Node) && setOpen(false)
    const esc = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.stopPropagation() // closes this and nothing behind it
      setOpen(false)
    }
    window.addEventListener('pointerdown', out)
    window.addEventListener('keydown', esc, true)
    return () => {
      window.removeEventListener('pointerdown', out)
      window.removeEventListener('keydown', esc, true)
    }
  }, [open])
  return (
    <div className="pdrop" ref={box}>
      <button className={className} aria-expanded={open} disabled={disabled} onClick={() => setOpen(!open)}>
        {name}
      </button>
      {open && <div className="pdrop-panel">{children(() => setOpen(false))}</div>}
    </div>
  )
}
