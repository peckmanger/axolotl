import type { Row } from '../storage/kinds'
import type { Share, ShareState } from '../storage/sync/remote'
import { blocksOf, versionsOf } from './experimentBuild'
import { sameThingKey } from './labLibrary'
import { experimentProtocols, nextExperimentCode, nextProjectCode, subtreeIds, toExperiment, type Experiment, type Project } from './projects'
import type { ProtocolVersion, Template } from './protocols'

// Sharing with one person (V2.34.0). What a copy consists of, how it becomes
// the other person's own, and the C numbers of projects you work on together.

export type ShareItem = Share['kind']

/** "a protocol", "their calendar": what an offer is about. */
export const thingOf = (kind: ShareItem) => (kind === 'calendar' ? 'their calendar' : kind === 'experiment' ? 'an experiment' : `a ${kind}`)

/** One line on an offer, saying what a yes means. */
export function offerMeans(s: Pick<Share, 'kind' | 'mode'>): string {
  if (s.kind === 'calendar') return 'You would be able to look at it next to yours'
  if (s.mode === 'copy') return 'A copy: you get your own, and change it freely'
  return s.kind === 'project' ? 'Collaborate: you would both work in the same project' : `Collaborate: you would both work on the same ${s.kind}`
}

/** Something of yours that another person works on, or was asked to. */
export const sharedOut = (state: ShareState | null | undefined, kind: ShareItem, id: string | null) =>
  (state?.by_me ?? []).filter((s) => s.mode === 'collaborate' && s.kind === kind && s.item === id && s.state !== 'declined')

// ------------------------------------------------------------------ C numbers

/**
 * A shared project's number is yours, not its owner's: 0003-0000-0002 in their
 * list is C1-0-2 in yours. Only for showing: what is stored keeps the owner's.
 */
export function numberFor(state: ShareState | null | undefined, projects: { id: string; code: string }[]): (code: string) => string {
  const roots = (state?.with_me ?? []).flatMap((s) => {
    const p = s.kind === 'project' && s.number && projects.find((x) => x.id === s.item)
    return p ? [{ code: p.code, as: `C${s.number}` }] : []
  })
  roots.sort((a, b) => b.code.length - a.code.length)
  return (code) => {
    const r = roots.find((x) => code === x.code || code.startsWith(`${x.code}-`))
    return r ? r.as + code.slice(r.code.length) : code
  }
}

// ------------------------------------------------------------------ copies

/** What travels with a copy. Rows as they are stored, without what is only the sender's. */
export interface CopyPayload {
  v: 1
  projects: Row[]
  experiments: Row[]
  protocol_versions: Row[]
  plasmids: Row[]
  primers: Row[]
}

export interface CopySource {
  projects: Project[]
  experiments: Experiment[]
  templates: Template[]
  /** Rows as stored, by kind. */
  rows: { projects: Row[]; experiments: Row[]; plasmids: Row[]; primers: Row[] }
}

const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g

const without = (row: Row, ...keys: string[]): Row => {
  const out = { ...row }
  for (const k of keys) delete out[k]
  return out
}

/** The rows a copy consists of. `version` is the one on screen, for a protocol. */
export function copyOf(kind: 'protocol' | 'experiment' | 'project', id: string, src: CopySource, versionRow: (v: ProtocolVersion) => Row, version?: ProtocolVersion): CopyPayload {
  const projects = kind === 'project' ? subtreeIds(src.projects, id) : new Set<string>()
  const experiments = src.experiments.filter((x) => !x.deleted_at && (kind === 'experiment' ? x.id === id : projects.has(x.project_id)))
  const versions = version ? [version] : experiments.flatMap((x) => versionsOf(src.templates, experimentProtocols(x), blocksOf(x)))
  const once = [...new Map(versions.map((v) => [v.id, v])).values()]
  const text = JSON.stringify(once.map((v) => v.modules))
  const used = new Set(text.match(UUID) ?? [])
  const rowOf = new Map(src.rows.experiments.map((r) => [r.id, r]))
  return {
    v: 1,
    projects: src.rows.projects.filter((r) => projects.has(r.id) && !r.deleted_at).map((r) => without(r, 'offloaded_at')),
    // A signature is on the sender's record. The copy is a new one, unsigned.
    experiments: experiments.flatMap((x) => (rowOf.has(x.id) ? [without(rowOf.get(x.id)!, 'signed_at', 'signed_by', 'corrections', 'witnesses')] : [])),
    protocol_versions: once.map((v) => ({ ...versionRow(v), folder: null, archived_at: null })),
    plasmids: src.rows.plasmids.filter((r) => used.has(r.id)).map((r) => ({ ...without(r, 'file_name', 'original_name', 'mime', 'bytes'), project_ids: [] })),
    primers: src.rows.primers.filter((r) => used.has(r.id)).map((r) => ({ ...r, ...('project_ids' in r ? { project_ids: [] } : {}) })),
  }
}

/** The id a copied row gets: always the same one for the same share, so making a copy twice makes it once. */
export async function copyId(shareId: string, id: string): Promise<string> {
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${shareId}:${id}`)))
  hash[6] = (hash[6] & 0x0f) | 0x50
  hash[8] = (hash[8] & 0x3f) | 0x80
  const hex = [...hash.slice(0, 16)].map((b) => b.toString(16).padStart(2, '0')).join('')
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
}

export interface CopyTarget {
  projects: Project[]
  experiments: Experiment[]
  /** Plasmids and primers you can see already, yours and the lab's. */
  have: { plasmids: { id: string; data: Row }[]; primers: { id: string; data: Row }[] }
  /** Where a copied experiment goes. Missing or gone: a project is made for it. */
  into: string | null
  /** The name for that project. */
  fallback: string
}

const list = (x: unknown): Row[] => (Array.isArray(x) ? x.filter((r): r is Row => !!r && typeof r === 'object' && typeof (r as Row).id === 'string') : [])

/** Turns what was sent into rows of your own: new ids, your numbers, and nothing you have already. */
export async function receive(shareId: string, raw: unknown, to: CopyTarget): Promise<[kind: 'projects' | 'plasmids' | 'primers' | 'protocol_versions' | 'experiments', row: Row][]> {
  const p = (raw && typeof raw === 'object' ? raw : {}) as Partial<Record<keyof CopyPayload, unknown>>
  const sent = { projects: list(p.projects), experiments: list(p.experiments), protocol_versions: list(p.protocol_versions), plasmids: list(p.plasmids), primers: list(p.primers) }
  const ids = new Map<string, string>()
  const fresh: { plasmids: Row[]; primers: Row[] } = { plasmids: [], primers: [] }
  for (const kind of ['plasmids', 'primers'] as const) {
    for (const r of sent[kind]) {
      const key = sameThingKey(kind, r)
      const twin = to.have[kind].find((h) => h.id === r.id) ?? (key ? to.have[kind].find((h) => sameThingKey(kind, h.data) === key) : undefined)
      ids.set(r.id, twin?.id ?? (await copyId(shareId, r.id)))
      if (!twin) fresh[kind].push(r)
    }
  }
  for (const r of [...sent.projects, ...sent.experiments, ...sent.protocol_versions]) ids.set(r.id, await copyId(shareId, r.id))
  for (const r of sent.protocol_versions) if (typeof r.template_id === 'string') ids.set(r.template_id, await copyId(shareId, r.template_id))
  const own = (r: Row) => JSON.parse(JSON.stringify(r).replace(UUID, (id) => ids.get(id) ?? id)) as Row

  const out: Awaited<ReturnType<typeof receive>> = []
  const projects = to.projects.slice()
  const experiments = to.experiments.slice()
  const place = (row: Row, parent: Project | null): Row => {
    const made = { ...row, parent_id: parent?.id ?? null, code: nextProjectCode(projects, parent) }
    projects.push(made as unknown as Project)
    out.push(['projects', made])
    return made
  }

  // Parents first, so each sub-project can take its number from its own.
  const waiting = sent.projects.map(own)
  while (waiting.length) {
    const next = waiting.findIndex((r) => !waiting.some((q) => q.id === r.parent_id))
    const [r] = waiting.splice(Math.max(next, 0), 1)
    place(r, projects.find((x) => x.id === r.parent_id) ?? null)
  }
  for (const kind of ['plasmids', 'primers'] as const) for (const r of fresh[kind]) out.push([kind, own(r)])
  for (const r of sent.protocol_versions) out.push(['protocol_versions', own(r)])
  for (const r of sent.experiments.map(own).sort((a, b) => String(a.code).localeCompare(String(b.code)))) {
    let project = projects.find((x) => x.id === r.project_id && !x.deleted_at) ?? projects.find((x) => x.id === to.into && !x.deleted_at)
    if (!project) project = place({ id: await copyId(shareId, 'project'), name: to.fallback, status: 'active', colour: '#0b0b0b' }, null) as unknown as Project
    const settings = { ...((r.settings as Record<string, unknown> | null) ?? {}) }
    delete settings.cultureIds // the sender's cultures
    const row = { ...r, project_id: project.id, settings, code: nextExperimentCode(project.code, experiments.filter((x) => x.project_id === project!.id)) }
    experiments.push(toExperiment(row))
    out.push(['experiments', row])
  }
  return out
}

