import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { AvatarPicture } from '../account/Avatar'
import { showCode, toProject } from '../domain/projects'
import { offerMeans, thingOf } from '../domain/sharing'
import { useAction } from '../lib/useAction'
import { COMPUTER } from '../lib/platform'
import { Empty, PageHead } from '../pages/Page'
import { Chip } from '../projects/ProjectsPages'
import { Tabs } from '../shell/SidePanel'
import { useRecords, useStorage } from '../storage/StorageProvider'
import type { Share } from '../storage/sync/remote'
import { showCalendar, useCalendarsOff } from './calendarOverlay'
import { usePeople, useShareState } from './useShares'

// "Shared with me" (V2.34.0): what others offer you, what they share, one
// section per person, and what you share yourself.

type Tab = 'all' | 'project' | 'experiment' | 'protocol' | 'mine'
type Sort = 'new' | 'name'

function when(iso: string) {
  const d = new Date(iso)
  const days = Math.round((new Date().setHours(12, 0, 0, 0) - new Date(d).setHours(12, 0, 0, 0)) / 86_400_000)
  if (days === 0) return `today, ${d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}`
  if (days === 1) return 'yesterday'
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', ...(days > 300 ? { year: 'numeric' } : {}) })
}
const TYPE = { project: 'Project', experiment: 'Experiment', protocol: 'Protocol', calendar: 'Calendar' }
const count = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`

export function SharedPage() {
  const state = useShareState()
  const { person } = usePeople()
  const [tab, setTab] = useState<Tab>('all')
  const [search, setSearch] = useState('')
  const [from, setFrom] = useState('')
  const [sort, setSort] = useState<Sort>('new')

  const withMe = useMemo(() => state?.with_me ?? [], [state])
  const offers = withMe.filter((s) => s.state === 'pending')
  const accepted = withMe.filter((s) => s.state === 'accepted')
  const things = accepted.filter((s) => s.kind !== 'calendar')
  const q = search.trim().toLowerCase()
  const shown = things
    .filter((s) => (tab === 'all' || s.kind === tab) && (!q || s.title.toLowerCase().includes(q) || person(s.person).name.toLowerCase().includes(q)))
    .sort((a, b) => (sort === 'name' ? a.title.localeCompare(b.title) : b.created_at.localeCompare(a.created_at)))
  const calendars = new Set(accepted.filter((s) => s.kind === 'calendar').map((s) => s.person))
  const everyone = [...new Set(accepted.map((s) => s.person))].sort((a, b) => person(a).name.localeCompare(person(b).name))
  const people = everyone.filter((p) => (!from || p === from) && (shown.some((s) => s.person === p) || (tab === 'all' && !q && calendars.has(p))))

  return (
    <>
      <PageHead crumb="People" title="Shared with me" />
      <Tabs<Tab>
        tabs={[
          { id: 'all', label: 'Everything', count: things.length },
          { id: 'project', label: 'Projects', count: things.filter((s) => s.kind === 'project').length },
          { id: 'experiment', label: 'Experiments', count: things.filter((s) => s.kind === 'experiment').length },
          { id: 'protocol', label: 'Protocols', count: things.filter((s) => s.kind === 'protocol').length },
          { id: 'mine', label: 'Shared by me', count: state?.by_me.length ?? 0 },
        ]}
        value={tab}
        onChange={setTab}
      />
      <div className="page">
        {state === null || state === undefined ? (
          <Empty title="Nothing to show yet">{state === null ? 'Sharing needs an account; the demo has none.' : 'This fills in after the next sync. If it stays empty, the database part of V2.34.0 has not been run (SETUP.md, Part 30).'}</Empty>
        ) : tab === 'mine' ? (
          <ByMe shares={state.by_me} />
        ) : (
          <>
            {everyone.length > 0 && (
              <div className="filterbar">
                <input className="input sm grow" type="search" placeholder="Search what others shared" aria-label="Search what others shared" value={search} onChange={(e) => setSearch(e.target.value)} />
                <select className="input sm" aria-label="Person" value={from} onChange={(e) => setFrom(e.target.value)}>
                  <option value="">Person: everyone</option>
                  {everyone.map((p) => (
                    <option key={p} value={p}>
                      Person: {person(p).name}
                    </option>
                  ))}
                </select>
                <select className="input sm" aria-label="Sort" value={sort} onChange={(e) => setSort(e.target.value as Sort)}>
                  <option value="new">Sort: newest</option>
                  <option value="name">Sort: name</option>
                </select>
              </div>
            )}
            {offers.length > 0 && (
              <div className="share-offers">
                {offers.map((s) => (
                  <Offer key={s.id} share={s} />
                ))}
              </div>
            )}
            {!accepted.length && !offers.length && (
              <Empty title="Nobody has shared anything with you yet">When somebody does, it waits here for your answer, and a line in the sidebar says so. To share something of your own, open it and choose Share.</Empty>
            )}
            {accepted.length > 0 && !people.length && <div className="row muted">Nothing matches.</div>}
            {people.map((p) => (
              <PersonSection key={p} id={p} shares={shown.filter((s) => s.person === p)} calendar={calendars.has(p)} />
            ))}
          </>
        )}
      </div>
    </>
  )
}

/** Something offered: who, what, and what a yes means. */
function Offer({ share: s }: { share: Share }) {
  const { storage } = useStorage()
  const { person } = usePeople()
  const { busy, error, run } = useAction()
  const who = person(s.person)
  const projects = useRecords('projects').map((r) => toProject(r.data))
  const [into, setInto] = useState('')
  const asks = s.kind === 'experiment' && s.mode === 'copy'
  const answer = (yes: boolean) =>
    run(async () => {
      await storage.shares!.answer(s.id, yes, into || null)
      if (yes) void storage.syncNow()
    })
  return (
    <section className="offer" aria-label={`From ${who.name}`}>
      <AvatarPicture avatar={who.avatar} size={42} label="" />
      <div className="grow">
        <b>{s.kind === 'calendar' ? `${who.name} wants to share their calendar` : `${who.name} wants to share “${s.title}”`}</b>
        <span className="muted">{offerMeans(s)}</span>
        {asks && (
          <label className="field inline sm">
            <span className="muted small">Put it in</span>
            <select className="input sm" value={into} onChange={(e) => setInto(e.target.value)} aria-label="Put the copy in">
              <option value="">A new project, “From {who.name}”</option>
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {showCode(p.code)} {p.name}
                </option>
              ))}
            </select>
          </label>
        )}
        {error && (
          <span className="error" role="alert">
            {error}
          </span>
        )}
      </div>
      <span className="actions tight" style={{ paddingTop: 0 }}>
        <button type="button" className="btn" disabled={busy} onClick={() => void answer(false)}>
          Decline
        </button>
        <button type="button" className="btn primary" disabled={busy} onClick={() => void answer(true)}>
          Accept
        </button>
      </span>
    </section>
  )
}

function PersonSection({ id, shares, calendar }: { id: string; shares: Share[]; calendar: boolean }) {
  const { storage } = useStorage()
  const { person } = usePeople()
  const { error, run } = useAction()
  const off = useCalendarsOff()
  const who = person(id)
  const cal = useShareState()?.with_me.find((s) => s.person === id && s.kind === 'calendar' && s.state === 'accepted')
  const leave = (s: Share) => {
    const ask =
      s.mode === 'copy' ? `Take “${s.title}” off this list? Your copy stays.` : s.kind === 'calendar' ? `Stop seeing ${who.name}’s calendar?` : `Leave “${s.title}”? It goes from your devices. What you changed stays with ${who.name}.`
    if (confirm(ask)) void run(() => storage.shares!.stop(s.id))
  }
  return (
    <section className="person-shares" aria-label={who.name}>
      <header>
        <AvatarPicture avatar={who.avatar} size={42} label="" />
        <h2>{who.name}</h2>
        <span className="muted">{count(shares.length, 'item')}</span>
        {calendar && cal && (
          <span className="person-cal">
            <label className="switchline">
              Show calendar
              <input type="checkbox" role="switch" checked={!off.has(id)} onChange={(e) => showCalendar(id, e.target.checked)} />
            </label>
            <button type="button" className="linkbtn" onClick={() => leave(cal)}>
              Remove
            </button>
          </span>
        )}
      </header>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {shares
        .filter((s) => s.kind === 'project' && s.mode === 'collaborate')
        .map((s) => (
          <ProjectCard key={s.id} share={s} onLeave={() => leave(s)} />
        ))}
      {shares
        .filter((s) => s.kind !== 'project' || s.mode === 'copy')
        .map((s) => (
          <ShareRow key={s.id} share={s} onLeave={() => leave(s)} />
        ))}
    </section>
  )
}

function ProjectCard({ share: s, onLeave }: { share: Share; onLeave: () => void }) {
  const projects = useRecords('projects', { shared: true }).filter((r) => r.owner === s.person)
  const inside = new Set<string>(s.item ? [s.item] : [])
  for (let grew = true; grew; ) {
    grew = false
    for (const p of projects) if (!inside.has(p.id) && inside.has(String(p.data.parent_id))) (inside.add(p.id), (grew = true))
  }
  const experiments = useRecords('experiments', { shared: true }).filter((r) => r.owner && inside.has(String(r.data.project_id)))
  const used = new Set(experiments.flatMap((r) => JSON.stringify([r.data.settings, r.data.protocol_template_id]).match(/[0-9a-f-]{36}/g) ?? []))
  const protocols = new Set(useRecords('protocol_versions', { shared: true }).filter((r) => r.owner && used.has(String(r.data.template_id))).map((r) => r.data.template_id))
  const here = projects.find((p) => p.id === s.item)
  return (
    <div className="pinned-project">
      <strong className="big">C{s.number}</strong>
      <div className="grow">
        <b>{String(here?.data.name ?? s.title)}</b>
        <span className="muted">
          Pinned project · {count(experiments.length, 'experiment')}, {count(protocols.size, 'protocol')} · you can edit
        </span>
      </div>
      <button type="button" className="linkbtn" onClick={onLeave}>
        Leave
      </button>
      {here ? (
        <Link className="btn" to={`/projects/${s.item}`}>
          Open project
        </Link>
      ) : (
        <span className="muted small">Arrives with the next sync</span>
      )}
    </div>
  )
}

function ShareRow({ share: s, onLeave }: { share: Share; onLeave: () => void }) {
  const { storage } = useStorage()
  const [copy, setCopy] = useState<string | null>(null)
  useEffect(() => {
    let live = true
    void storage.shares?.copyPath(s).then((p) => live && setCopy(p))
    return () => {
      live = false
    }
  }, [storage, s])
  const versions = useRecords('protocol_versions', { shared: true })
  const experiments = useRecords('experiments', { shared: true })
  const id = s.mode === 'copy' ? copy?.split('/').pop() : s.item
  const latest = s.kind === 'protocol' ? versions.filter((r) => r.data.template_id === id).sort((a, b) => Number(b.data.version_no) - Number(a.data.version_no))[0] : undefined
  const x = s.kind === 'experiment' ? experiments.find((r) => r.id === id) : undefined
  const running = useRecords('runs', { shared: true }).find((r) => x && r.data.experiment_ref === x.id && (r.data.status === 'running' || r.data.status === 'paused'))
  const to = s.mode === 'copy' ? copy : latest || x ? `/${s.kind}s/${s.item}` : null
  const code = latest ? `v${latest.data.version_no}` : x ? showCode(String(x.data.code ?? '')) : ''
  return (
    <div className="row share-row">
      <span className="muted share-type">{TYPE[s.kind]}</span>
      <b className="num share-code">{code}</b>
      <span className="grow strong">{String((latest ?? x)?.data.name ?? s.title)}</span>
      {running && (
        <Link className="tag live" to={`/runs/${running.id}`}>
          Running now
        </Link>
      )}
      <span className="tag outline">{s.mode === 'copy' ? 'Your copy' : 'Collaborate'}</span>
      <span className="muted share-when">{when(s.created_at)}</span>
      <button type="button" className="linkbtn" onClick={onLeave}>
        {s.mode === 'copy' ? 'Clear' : 'Leave'}
      </button>
      {to ? (
        <Link className="linkbtn" to={to}>
          Open
        </Link>
      ) : (
        <span className="muted small">{s.mode === 'copy' ? (storage.role === 'viewer' ? `Made on your ${COMPUTER}` : 'Being made') : 'Next sync'}</span>
      )}
    </div>
  )
}

const STATE = { pending: 'Waiting for an answer', accepted: 'Accepted', declined: 'Declined' }

function ByMe({ shares }: { shares: Share[] }) {
  const { storage } = useStorage()
  const { person } = usePeople()
  const { busy, error, run } = useAction()
  if (!shares.length) return <Empty title="You are not sharing anything">Open a project, an experiment or a protocol and choose Share. Your calendar has the same button.</Empty>
  const label = (s: Share) => (s.state === 'pending' ? 'Withdraw' : s.state === 'accepted' && s.mode === 'collaborate' ? 'Stop' : 'Clear')
  const stop = (s: Share) => {
    if (label(s) === 'Stop' && !confirm(`Stop sharing “${s.title}” with ${person(s.person).name}? It goes from their devices the next time they sync. What they changed stays.`)) return
    void run(() => storage.shares!.stop(s.id))
  }
  return (
    <section className="section" aria-label="Shared by me">
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {shares.map((s) => (
        <div key={s.id} className="row share-row">
          <span className="muted share-type">{TYPE[s.kind]}</span>
          <span className="grow strong">{s.kind === 'calendar' ? 'Your calendar' : s.title}</span>
          <span className="person">
            <AvatarPicture avatar={person(s.person).avatar} size={24} label="" /> {person(s.person).name}
          </span>
          <span className="tag outline">{s.mode === 'copy' ? 'Copy' : s.kind === 'calendar' ? 'To look at' : 'Collaborate'}</span>
          <span className="muted share-when">{STATE[s.state]}</span>
          {/* A copy that is on its way cannot be called back. */}
          {!(s.mode === 'copy' && s.state === 'accepted' && !s.copied_at) && (
            <button type="button" className="linkbtn" disabled={busy} onClick={() => stop(s)}>
              {label(s)}
            </button>
          )}
        </div>
      ))}
    </section>
  )
}

/** On the Projects page: the projects others share with you, under their C numbers. */
export function SharedProjects() {
  const state = useShareState()
  const { person } = usePeople()
  const records = useRecords('projects', { shared: true })
  const shares = (state?.with_me ?? []).filter((s) => s.kind === 'project' && s.mode === 'collaborate' && s.state === 'accepted' && records.some((r) => r.id === s.item))
  if (!shares.length) return null
  return (
    <section className="section" aria-label="Shared with you">
      <h2 className="h2">Shared with you</h2>
      <div className="rule-top">
        {shares
          .sort((a, b) => (a.number ?? 0) - (b.number ?? 0))
          .map((s) => {
            const p = records.find((r) => r.id === s.item)!
            return (
              <Link key={s.id} className="row link" to={`/projects/${s.item}`}>
                <Chip colour={String(p.data.colour ?? 'var(--ink)')} label={`C${s.number}`} />
                <span className="grow strong">{String(p.data.name)}</span>
                <span className="person muted">
                  <AvatarPicture avatar={person(s.person).avatar} size={22} label="" /> {person(s.person).name}
                </span>
              </Link>
            )
          })}
      </div>
    </section>
  )
}

/** For the alert area: what waits for your answer. */
export function useOffers(): { id: string; text: string }[] {
  const state = useShareState()
  const { person } = usePeople()
  return useMemo(() => (state?.with_me ?? []).filter((s) => s.state === 'pending').map((s) => ({ id: s.id, text: `${person(s.person).name} wants to share ${thingOf(s.kind)}` })), [state, person])
}
