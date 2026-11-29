import { useEffect, type ReactNode } from 'react'

/**
 * A panel that slides in from the right on the Mac (full screen on the phone)
 * for small edits, so the page behind stays in view. Esc or × closes it.
 */
export function SidePanel({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  useEffect(() => {
    const key = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [onClose])
  return (
    <>
      <div className="panel-scrim" onClick={onClose} aria-hidden="true" />
      <aside className="sidepanel" role="dialog" aria-label={title}>
        <header className="sidepanel-head">
          <h2 className="h2">{title}</h2>
          <button className="iconbtn" aria-label="Close" onClick={onClose}>
            ×
          </button>
        </header>
        <div className="sidepanel-body">{children}</div>
      </aside>
    </>
  )
}

/** Tabs under a page head. */
export function Tabs<T extends string>({ tabs, value, onChange }: { tabs: { id: T; label: string; count?: number }[]; value: T; onChange: (t: T) => void }) {
  return (
    <div className="vtabs" role="tablist">
      {tabs.map((t) => (
        <button key={t.id} role="tab" aria-selected={value === t.id} className={value === t.id ? 'on' : ''} onClick={() => onChange(t.id)}>
          {t.label}
          {t.count !== undefined && <span className="num muted">{t.count}</span>}
        </button>
      ))}
    </div>
  )
}
