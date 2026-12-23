import { useMemo } from 'react'
import { AvatarPicture } from '../account/Avatar'
import type { Experiment } from '../domain/projects'
import { byOf, type Entry } from '../domain/runs'
import { useOther, useRecords } from '../storage/StorageProvider'
import { usePeople, useShareState, type Someone } from './useShares'

export interface Crew {
  owner: Someone | null
  /** Everybody else on the experiment. Somebody you share it with sees you and whoever has written in the run. */
  others: Someone[]
  /** Who made an entry. */
  author: (e: Entry) => Someone | null
}

/** Who works on a run: the owner of its experiment and the people it is shared with. */
export function useCrew(experiment: Experiment | undefined, entries: Entry[]): Crew {
  const other = useOther()
  const state = useShareState()
  const { person } = usePeople()
  const projects = useRecords('projects')
  return useMemo(() => {
    const owner = other?.owner ?? state?.me
    const above = new Set<string>()
    for (let p = experiment?.project_id; p && !above.has(p); p = String(projects.find((r) => r.id === p)?.data.parent_id ?? '')) above.add(p)
    const sharedWith = (state?.by_me ?? []).filter((s) => s.mode === 'collaborate' && s.state === 'accepted' && s.item && ((s.kind === 'experiment' && s.item === experiment?.id) || (s.kind === 'project' && above.has(s.item)))).map((s) => s.person)
    const wrote = entries.flatMap((e) => byOf(e)?.id ?? [])
    const ids = new Set([...(other ? [state?.me ?? ''] : sharedWith), ...wrote].filter((x) => x && x !== owner))
    // The name an entry was written under stays, also when that person has left.
    const written = new Map(entries.flatMap((e) => (byOf(e) ? [[byOf(e)!.id, byOf(e)!.name] as const] : [])))
    const known = (id: string): Someone => {
      const p = person(id)
      return p.known ? p : { ...p, name: written.get(id) ?? p.name }
    }
    return {
      owner: owner ? person(owner) : null,
      others: [...ids].map(known),
      author: (e) => (byOf(e) ? known(byOf(e)!.id) : owner ? person(owner) : null),
    }
  }, [other, state, person, projects, experiment, entries])
}

const at = (iso: string) => new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })

/** "Lena, 13:09" with her picture. */
export function By({ who, when }: { who: Someone | null; when: string }) {
  if (!who) return null
  return (
    <span className="by muted">
      <AvatarPicture avatar={who.avatar} size={22} label="" /> {who.name}, {at(when)}
    </span>
  )
}

/** The people on the run, and what each may do. */
export function RunPeople({ crew, me }: { crew: Crew; me: string | undefined }) {
  if (!crew.owner || !crew.others.length) return null
  const line = (p: Someone, what: string) => (
    <li key={p.id}>
      <AvatarPicture avatar={p.avatar} size={34} label="" />
      <span>
        <b>{p.id === me ? `${p.name} (you)` : p.name}</b>
        <span className="muted">{what}</span>
      </span>
    </li>
  )
  return (
    <section className="section" aria-label="On this experiment">
      <h2 className="h2">On this experiment</h2>
      <ul className="crew">
        {line(crew.owner, crew.owner.id === me ? 'Owner, the record is yours' : 'Owner, the record is theirs')}
        {crew.others.map((p) => line(p, 'Can tick steps and add notes'))}
      </ul>
    </section>
  )
}
