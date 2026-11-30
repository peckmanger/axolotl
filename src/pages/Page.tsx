import type { ReactNode } from 'react'
import { useNavigate } from 'react-router-dom'
import { useTabTitle } from '../shell/tabs'

/**
 * Back and forward, under the section title on every page. The phone has no
 * browser chrome once the app is installed, and the Mac's own back button is
 * a long way from where you are looking, so both get a pair here.
 */
function History() {
  const navigate = useNavigate()
  return (
    <div className="histnav">
      <button type="button" className="iconbtn" aria-label="Back" title="Back" onClick={() => navigate(-1)}>
        ‹
      </button>
      <button type="button" className="iconbtn" aria-label="Forward" title="Forward" onClick={() => navigate(1)}>
        ›
      </button>
    </div>
  )
}

export function PageHead({ crumb, title, actions, tabTitle }: { crumb: string; title: string; actions?: ReactNode; tabTitle?: string }) {
  useTabTitle(tabTitle ?? title)
  return (
    <header className="page-head">
      <div className="page-head-main">
        <div className="eyebrow signal">{crumb}</div>
        <h1 className="h1">{title}</h1>
        <History />
      </div>
      {actions}
    </header>
  )
}

export function Empty({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="empty">
      <strong>{title}</strong>
      <p>{children}</p>
    </div>
  )
}
