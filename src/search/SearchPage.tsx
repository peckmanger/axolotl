import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { countKinds, kindLabel, search, searchItems, SEARCH_KINDS, SEARCH_SORTS, words, type SearchHit, type SearchKind, type SearchSort } from '../domain/search'
import { PageHead } from '../pages/Page'
import { useEvents, useTasks } from '../plan/usePlan'
import { useExperiments, useProjects, useTemplates } from '../projects/ProjectsPages'
import { useReagents } from '../reagents/useReagents'
import { useRecipes } from '../recipes/useRecipes'
import { usePlasmids, usePrimers } from '../plasmids/PlasmidsPages'
import { usePapers } from '../papers/usePapers'
import { useNotes } from '../notes/NotesPages'
import { useCultures } from '../cultures/useCultures'
import { useMouseHouse } from '../mice/useMice'
import { opt, useShortcutsOn } from '../shell/shortcuts'

// The Search tab (V2.4.0): one bar, everything in Axolotl searched as you
// type, filter and sort under the bar, results tagged with what they are.
// The query lives in the address (?q=), so a search tab keeps it.

export function SearchPage() {
  const [params, setParams] = useSearchParams()
  // Typed into local state and copied to the address a moment later: driving
  // the field from the address dropped keys typed quickly.
  const [q, setQ] = useState(() => params.get('q') ?? '')
  useEffect(() => {
    const t = setTimeout(() => {
      if ((params.get('q') ?? '') !== q) setParams(q ? { q } : {}, { replace: true })
    }, 300)
    return () => clearTimeout(t)
  }, [q, params, setParams])
  const [kinds, setKinds] = useState<SearchKind[]>([])
  const [sort, setSort] = useState<SearchSort>('best')
  const input = useRef<HTMLInputElement>(null)
  const navigate = useNavigate()
  const shortcuts = useShortcutsOn()

  const projects = useProjects().live
  const experiments = useExperiments().live
  const templates = useTemplates()
  const { reagents } = useReagents()
  const recipes = useRecipes()
  const plasmids = usePlasmids()
  const primers = usePrimers()
  const notes = useNotes()
  const cultures = useCultures(true).lines
  const { cages, mice } = useMouseHouse()
  const events = useEvents()
  const tasks = useTasks()
  const papers = usePapers()
  const items = useMemo(
    () => searchItems({ projects, experiments, templates, reagents, recipes, plasmids, primers, notes, cultures, mice, cages, events, tasks, papers }),
    [projects, experiments, templates, reagents, recipes, plasmids, primers, notes, cultures, mice, cages, events, tasks, papers],
  )
  const all = useMemo(() => search(items, q, { sort }), [items, q, sort])
  const counts = countKinds(all)
  const hits = kinds.length ? all.filter((h) => kinds.includes(h.item.kind)) : all

  // "/" anywhere on the page, outside a field, goes back to the bar.
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null
      if (e.key !== '/' || e.metaKey || e.ctrlKey || e.altKey || t?.closest('input, textarea, select, [contenteditable="true"]')) return
      e.preventDefault()
      input.current?.focus()
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [])

  const toggleKind = (k: SearchKind) => setKinds((s) => (s.includes(k) ? s.filter((x) => x !== k) : [...s, k]))
  const shownKinds = SEARCH_KINDS.filter((k) => counts.get(k.id) || kinds.includes(k.id))

  return (
    <>
      <PageHead crumb="Search" title="Search" tabTitle={q ? `Search: ${q}` : 'Search'} />
      <div className="page">
        <div className="search-bar">
          <input
            ref={input}
            className="input"
            type="search"
            autoFocus
            placeholder="Experiments, protocols, reagents, notes, tags… or today, next week"
            aria-label="Search everything"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && hits[0]) navigate(hits[0].item.path)
            }}
          />
        </div>
        <div className="search-filters">
          <div className="tagpicks" role="group" aria-label="Filter by kind">
            {shownKinds.map((k) => (
              <button key={k.id} type="button" className={`tagpick${kinds.includes(k.id) ? ' on' : ''}`} aria-pressed={kinds.includes(k.id)} onClick={() => toggleKind(k.id)}>
                {k.label} <span className="num muted">{counts.get(k.id) ?? 0}</span>
              </button>
            ))}
            {kinds.length > 0 && (
              <button type="button" className="linkbtn" onClick={() => setKinds([])}>
                Clear
              </button>
            )}
          </div>
          <select className="input sm search-sort" aria-label="Sort results" value={sort} onChange={(e) => setSort(e.target.value as SearchSort)}>
            {SEARCH_SORTS.map((s) => (
              <option key={s.id} value={s.id}>
                Sort: {s.label}
              </option>
            ))}
          </select>
        </div>

        <section className="section rule-top" aria-label="Results">
          {!words(q).length ? (
            <p className="hint">
              Type to search names, text, tags and codes across Axolotl. Try a word, a #tag, a code such as 1.1-2, or today, tomorrow, last week.
              {shortcuts && ` ${opt('Space')} opens Search in a new tab from anywhere.`}
            </p>
          ) : hits.length === 0 ? (
            <div className="row muted">Nothing found for “{q}”.</div>
          ) : (
            <>
              <div className="row small muted">
                {hits.length} result{hits.length === 1 ? '' : 's'}
              </div>
              {hits.slice(0, 200).map((h) => (
                <Result key={`${h.item.kind}-${h.item.id}`} hit={h} terms={words(q)} onOpen={() => navigate(h.item.path)} />
              ))}
            </>
          )}
        </section>
      </div>
    </>
  )
}

function Result({ hit, terms, onOpen }: { hit: SearchHit; terms: string[]; onOpen: () => void }) {
  const { item } = hit
  return (
    <div className="row search-hit">
      <span className={`tag search-kind k-${item.kind}`}>{kindLabel(item.kind)}</span>
      <span className="grow search-text">
        <button type="button" className="search-title" onClick={onOpen}>
          {mark(item.title, terms)}
        </button>
        {item.sub && <small className="muted">{item.sub}</small>}
        {hit.snippet && <small className="search-snippet">{mark(hit.snippet, terms)}</small>}
      </span>
      <button type="button" className="btn sm" onClick={onOpen} aria-label={`Open ${item.title}`}>
        Open
      </button>
    </div>
  )
}

/** The text with each search word marked. */
function mark(text: string, terms: string[]): ReactNode {
  if (!terms.length) return text
  const esc = terms.map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).filter(Boolean)
  if (!esc.length) return text
  const parts = text.split(new RegExp(`(${esc.join('|')})`, 'gi'))
  return parts.map((p, i) => (i % 2 ? <mark key={i}>{p}</mark> : p))
}
