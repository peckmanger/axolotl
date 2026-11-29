import type { ReactNode } from 'react'

export function PageHead({ crumb, title, actions }: { crumb: string; title: string; actions?: ReactNode }) {
  return (
    <header className="page-head">
      <div>
        <div className="eyebrow signal">{crumb}</div>
        <h1 className="h1">{title}</h1>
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
