import { useEffect, type ReactNode } from 'react'

/** The frame Add papers and Import a library open in, over the library. */
export function Dialog({ title, onClose, children, narrow }: { title: string; onClose: () => void; children: ReactNode; narrow?: boolean }) {
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      // A form open on top of this one closes first.
      if (document.querySelector('.sidepanel')) return
      onClose()
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [onClose])
  return (
    <>
      <div className="modal-scrim" onClick={onClose} aria-hidden="true" />
      <div className={`modal pdialog${narrow ? ' narrow' : ''}`} role="dialog" aria-modal="true" aria-label={title}>
        <div className="pdialog-head">
          <h2 className="h1">{title}</h2>
          <button className="btn" onClick={onClose}>
            Close
          </button>
        </div>
        {children}
      </div>
    </>
  )
}
