import { useEffect, type ReactNode } from 'react'

// The full-screen moments in experiment mode: a new protocol starting, the
// end of a day, the end of the protocol. A coloured screen that sweeps in, so
// it is obvious across the bench without reading anything. Tap the button
// (or press Enter / Escape) to carry on.

export function Splash({ tone, children, action, onClose, secondary }: { tone: 'start' | 'day' | 'end'; children: ReactNode; action: string; onClose: () => void; secondary?: { label: string; onClick: () => void } }) {
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Enter') onClose()
      if (e.key === 'Escape') (secondary?.onClick ?? onClose)()
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [onClose, secondary])
  return (
    <div className={`splash splash-${tone}`} role="dialog" aria-modal="true" aria-label={action}>
      <div className="splash-rings" aria-hidden="true">
        <i />
        <i />
        <i />
      </div>
      <div className="splash-body">{children}</div>
      <div className="splash-actions">
        <button className="btn splash-go" autoFocus onClick={onClose}>
          {action}
        </button>
        {secondary && (
          <button className="linkbtn" onClick={secondary.onClick}>
            {secondary.label}
          </button>
        )}
      </div>
    </div>
  )
}

/** "tomorrow at 10:00", "Fri 5 Dec at 15:05", "today at 18:30". */
export function dayAndTime(d: Date, now: Date = new Date()): string {
  const day = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime()
  const diff = Math.round((day(d) - day(now)) / 86400000)
  const time = d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })
  const when = diff === 0 ? 'today' : diff === 1 ? 'tomorrow' : d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })
  return `${when} at ${time}`
}
