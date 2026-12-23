import { useState } from 'react'
import { cleanDoi, cleanPmcid, cleanPmid, PAPER_FORMS, PAPER_TYPES, parseKeywords, type Author, type Paper, type PaperForm, type PaperMeta, type PaperType } from '../domain/papers'
import { fullPages, parseAuthor } from '../domain/citations'
import { useAction } from '../lib/useAction'
import { SidePanel } from '../shell/SidePanel'
import { lookUp } from './lookup'
import { usePaperSettings } from './usePapers'

// Every field of an entry, in the panel on the right: for typing one in by
// hand and for correcting what a lookup got wrong.

const authorLine = (a: Author) => (a.given ? `${a.family}, ${a.given}` : a.family)

type Draft = Record<'title' | 'authors' | 'year' | 'journal' | 'journal_abbrev' | 'volume' | 'issue' | 'pages' | 'publisher' | 'doi' | 'pmid' | 'pmcid' | 'url' | 'keywords' | 'abstract', string> & { form: PaperForm; type: PaperType }

const draftOf = (p: PaperMeta): Draft => ({
  form: p.form,
  type: p.type,
  title: p.title,
  authors: p.authors.map(authorLine).join('\n'),
  year: p.year ?? '',
  journal: p.journal ?? '',
  journal_abbrev: p.journal_abbrev ?? '',
  volume: p.volume ?? '',
  issue: p.issue ?? '',
  pages: p.pages ?? '',
  publisher: p.publisher ?? '',
  doi: p.doi ?? '',
  pmid: p.pmid ?? '',
  pmcid: p.pmcid ?? '',
  url: p.url ?? '',
  keywords: p.keywords.join(', '),
  abstract: p.abstract ?? '',
})

const opt = (s: string) => s.trim() || null
const metaOf = (d: Draft): PaperMeta => ({
  form: d.form,
  type: d.type,
  title: d.title.replace(/\s+/g, ' ').trim(),
  authors: d.authors
    .split('\n')
    // A line without a comma may still be "Trager W"; a group's name stays whole.
    .map((l) => parseAuthor(l))
    .filter((a) => a.family),
  year: opt(d.year),
  journal: opt(d.journal),
  journal_abbrev: opt(d.journal_abbrev),
  volume: opt(d.volume),
  issue: opt(d.issue),
  pages: fullPages(d.pages),
  publisher: opt(d.publisher),
  doi: cleanDoi(d.doi),
  pmid: cleanPmid(d.pmid),
  pmcid: cleanPmcid(d.pmcid),
  url: /^https?:\/\//i.test(d.url.trim()) ? d.url.trim() : null,
  keywords: parseKeywords(d.keywords),
  abstract: opt(d.abstract),
})

export function PaperEditor({ paper, isNew, busy, onSave, onClose }: { paper: Paper; isNew?: boolean; busy: boolean; onSave: (p: Paper) => void; onClose: () => void }) {
  const [d, setD] = useState(() => draftOf(paper))
  const [settings] = usePaperSettings()
  const look = useAction()
  const set = (key: keyof Draft) => (e: { target: { value: string } }) => setD((was) => ({ ...was, [key]: e.target.value }))
  const id = (key: string) => `pe-${key}`
  const line = (key: keyof Draft, label: string, extra: { placeholder?: string; hint?: string } = {}) => (
    <div className="field">
      <label htmlFor={id(key)}>{label}</label>
      <input id={id(key)} className="input sm keepcase" value={d[key]} placeholder={extra.placeholder} onChange={set(key)} />
      {extra.hint && <p className="hint">{extra.hint}</p>}
    </div>
  )
  const known = cleanDoi(d.doi) ? { doi: cleanDoi(d.doi)! } : cleanPmid(d.pmid) ? { pmid: cleanPmid(d.pmid)! } : cleanPmcid(d.pmcid) ? { pmcid: cleanPmcid(d.pmcid)! } : null
  const fill = () =>
    look.run(async () => {
      const found = await lookUp({ text: d.title, ...known })
      if (!found) throw new Error('Neither Crossref nor Europe PMC knows that number. Check it for a typing mistake.')
      const m = found.meta
      // Your own tags stay; the rest is what the publisher says.
      setD({ ...draftOf(m), keywords: d.keywords || m.keywords.join(', ') })
    })
  return (
    <SidePanel title={isNew ? 'New paper' : 'Edit entry'} onClose={onClose}>
      <form
        className="stack paper-form"
        onSubmit={(e) => {
          e.preventDefault()
          if (d.title.trim()) onSave({ ...paper, ...metaOf(d) })
        }}
      >
        {line('doi', 'DOI', { placeholder: '10.1038/nature12876' })}
        {settings.lookup && (
          <div className="actions tight">
            <button type="button" className="btn sm" disabled={!known || look.busy} onClick={() => void fill()}>
              {look.busy ? 'Looking…' : 'Fill in from the DOI or PMID'}
            </button>
          </div>
        )}
        {look.error && (
          <p className="error" role="alert">
            {look.error}
          </p>
        )}
        <div className="field">
          <label htmlFor={id('title')}>Title</label>
          <textarea id={id('title')} className="input sm keepcase" rows={3} required value={d.title} onChange={set('title')} />
        </div>
        <div className="field">
          <label htmlFor={id('authors')}>Authors</label>
          <textarea id={id('authors')} className="input sm keepcase" rows={4} value={d.authors} placeholder={'Trager, William\nJensen, James B.'} onChange={set('authors')} />
          <p className="hint">One to a line, the family name first.</p>
        </div>
        <div className="grid-two">
          {line('year', 'Year')}
          <div className="field">
            <label htmlFor={id('form')}>Kind</label>
            <select id={id('form')} className="input sm" value={d.form} onChange={set('form')}>
              {PAPER_FORMS.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.label}
                </option>
              ))}
            </select>
          </div>
        </div>
        {line('journal', d.form === 'chapter' ? 'Book' : 'Journal')}
        {line('journal_abbrev', 'Journal, short', { placeholder: 'Nat. Methods', hint: 'Used by Vancouver, Nature and Cell.' })}
        <div className="grid-two">
          {line('volume', 'Volume')}
          {line('issue', 'Issue')}
        </div>
        <div className="grid-two">
          {line('pages', 'Pages or article number')}
          {line('publisher', 'Publisher')}
        </div>
        <div className="grid-two">
          {line('pmid', 'PMID')}
          {line('pmcid', 'PMCID')}
        </div>
        {line('url', 'Web address')}
        <div className="grid-two">
          <div className="field">
            <label htmlFor={id('type')}>Type</label>
            <select id={id('type')} className="input sm" value={d.type} onChange={set('type')}>
              {PAPER_TYPES.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.label}
                </option>
              ))}
            </select>
          </div>
          {line('keywords', 'Tags', { placeholder: 'synchronization, ML10' })}
        </div>
        <div className="field">
          <label htmlFor={id('abstract')}>Abstract</label>
          <textarea id={id('abstract')} className="input sm keepcase" rows={6} value={d.abstract} onChange={set('abstract')} />
        </div>
        <div className="actions">
          <button className="btn primary" type="submit" disabled={busy || !d.title.trim()}>
            {isNew ? 'Add paper' : 'Save'}
          </button>
          <button className="btn" type="button" onClick={onClose}>
            Cancel
          </button>
        </div>
      </form>
    </SidePanel>
  )
}
