import type { PaperMeta } from '../domain/papers'

/** "Nature 505(7481), 50–55" */
export function placeLine(p: PaperMeta): string {
  const at = `${p.volume ?? ''}${p.issue ? `(${p.issue})` : ''}`
  return [[p.journal, at].filter(Boolean).join(' '), p.pages].filter(Boolean).join(', ')
}

/** The first few authors, and that there are more. */
export function authorLine(p: PaperMeta, most = 6): string {
  const names = p.authors.map((a) => [a.family, a.given.split(/[\s.-]+/).filter(Boolean).map((g) => [...g][0]).join('')].filter(Boolean).join(' '))
  return names.length > most ? `${names.slice(0, most).join(', ')} and ${names.length - most} more` : names.join(', ')
}

export const niceDay = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })
export const megabytes = (bytes: number) => (bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`)
