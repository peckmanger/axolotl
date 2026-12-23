import { copyId, receive } from '../../domain/sharing'
import { nextExperimentCode, toExperiment, toProject } from '../../domain/projects'
import type { Foreign, LocalCache, LocalRecord } from '../cache'
import { SHARED_KINDS, type Kind, type Row } from '../kinds'
import { stableStringify } from '../stable'
import type { LabState, Share, SharedRemote, ShareState, SyncPosition, TogetherState } from './remote'
import { LAB_STATE } from './labSync'

// Keeps this device's copy of what others share with you (V2.34.0). It works
// like the lab library's: one question per round, and only the kinds whose
// fingerprint changed are fetched. What stops being shared goes from this
// device at the next round. None of it is ever written to your folder.

/** Where the last answer is kept, so the app knows it offline. */
export const SHARE_STATE = 'share:state'
/** Witnessing (V2.35.0). It being there at all means the server takes entries from everybody on an experiment. */
export const TOGETHER_STATE = 'share:together'
const cursorKey = (kind: Kind) => `share:cursor:${kind}`
const heldKey = (kind: Kind) => `share:held:${kind}`
const PAGE = 500
const OVERLAP_MS = 5000

export class ShareRuleError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'ShareRuleError'
  }
}

/** What a kind is listed under in `edit`: a protocol goes by its template. */
const editKey = (kind: Kind, row: Row) => String(kind === 'protocol_versions' ? row.template_id : row.id)

export class ShareSync {
  private running: Promise<void> | null = null

  constructor(
    private cache: LocalCache,
    readonly remote: SharedRemote,
  ) {}

  state(): Promise<ShareState | undefined> {
    return this.cache.getMeta<ShareState>(SHARE_STATE)
  }

  together(): Promise<TogetherState | undefined> {
    return this.cache.getMeta<TogetherState>(TOGETHER_STATE)
  }

  /** One round at a time; a second caller shares the first one's. */
  sync(): Promise<void> {
    this.running ??= this.run().finally(() => {
      this.running = null
    })
    return this.running
  }

  /** Asks again even if a round is under way, for after a change you made. */
  async refresh(): Promise<void> {
    await this.running?.catch(() => undefined)
    await this.sync()
  }

  private async run() {
    const next = await this.remote.state()
    if (!next) return
    if (stableStringify(await this.state()) !== stableStringify(next)) await this.cache.setMeta(SHARE_STATE, next)
    const together = await this.remote.together()
    if (together && stableStringify(await this.together()) !== stableStringify(together)) await this.cache.setMeta(TOGETHER_STATE, together)
    for (const kind of SHARED_KINDS) await this.pull(kind, next.me, stableStringify(next.kinds[kind] ?? null))
  }

  /** What came from the server through a share. */
  private async held(kind: Kind): Promise<LocalRecord[]> {
    return (await this.cache.list(kind, { includeDeleted: true, shared: true })).filter((r) => r.owner && r.serverUpdatedAt)
  }

  private async pull(kind: Kind, me: string, there: string) {
    if ((await this.cache.getMeta<string>(heldKey(kind))) === there) return
    await this.fetch(kind, me, (await this.cache.getMeta<string>(cursorKey(kind))) ?? null)
    const ids = new Set(await this.remote.listIds(kind, me))
    for (const r of await this.cache.list(kind, { includeDeleted: true, shared: true })) {
      // A row you made and have not sent yet is not there either: it stays.
      if (r.owner && !ids.has(r.id) && (r.serverUpdatedAt || !r.dirty)) await this.cache.letGo(kind, r.id, 'shared')
    }
    // Newly shared, but written long ago: older than the cursor.
    if ((await this.held(kind)).length < ids.size) await this.fetch(kind, me, null)
    await this.cache.setMeta(heldKey(kind), there)
  }

  private async fetch(kind: Kind, me: string, cursor: string | null) {
    let after: SyncPosition | null = cursor ? { updatedAt: new Date(Date.parse(cursor) - OVERLAP_MS).toISOString(), id: '' } : null
    for (;;) {
      const rows = await this.remote.changesSince(kind, me, after, PAGE)
      await this.cache.applyRemote(kind, rows, 'shared')
      if (!rows.length) return
      const last = rows[rows.length - 1]
      after = { updatedAt: last.updated_at, id: last.id }
      await this.cache.setMeta(cursorKey(kind), last.updated_at)
      if (rows.length < PAGE) return
    }
  }

  // ------------------------------------------------------------- saving

  private async nameOf(id: string): Promise<string> {
    return (await this.cache.getMeta<LabState>(LAB_STATE))?.people.find((p) => p.id === id)?.name?.trim() || 'Somebody'
  }

  /**
   * Whose this record is, when somebody shares it with you: the record itself,
   * or what it belongs in (an experiment in their project, a new version of
   * their protocol). Null when it is not a matter of sharing: your own, or the
   * lab library's to answer. Refuses here what the server would refuse.
   */
  async ownerFor(kind: Kind, row: Row, existing?: LocalRecord): Promise<{ of: Foreign; row: Row } | null> {
    let from: LocalRecord | undefined = existing?.shared ? existing : undefined
    if (!existing) {
      if (kind === 'experiments') from = await this.cache.get('projects', String(row.project_id))
      else if (kind === 'runs' && row.experiment_ref) from = await this.cache.get('experiments', String(row.experiment_ref))
      else if (kind === 'run_entries') from = await this.cache.get('runs', String(row.run_id))
      else if (kind === 'projects' && row.parent_id) from = await this.cache.get('projects', String(row.parent_id))
      else if (kind === 'protocol_versions') {
        const all = (await this.cache.list(kind, { includeDeleted: true, lab: true, shared: true })).filter((r) => r.data.template_id === row.template_id)
        from = all.some((r) => !r.owner) ? undefined : all.find((r) => r.shared)
      }
    }
    if (!from?.owner || !from.shared) return null
    const name = await this.nameOf(from.owner)
    if (kind === 'runs') throw new ShareRuleError(`Only ${name} can start or finish a run of this experiment. Make a copy to run it yourself.`)
    if (kind === 'run_entries') return { of: { owner: from.owner, shared: true, scope: 'shared' }, row: await this.signedEntry(from, row, name) }
    if (kind === 'projects' && !existing) throw new ShareRuleError(`Only ${name} can add sub-projects here.`)
    const edit = (await this.state())?.edit
    const may =
      kind === 'experiments' && !existing
        ? edit?.projects.includes(String(row.project_id))
        : (kind === 'projects' || kind === 'experiments' || kind === 'protocol_versions') && edit?.[kind].includes(editKey(kind, row))
    if (!may) {
      if (from.lab) return null // the library's rules may still allow it
      throw new ShareRuleError(`${name} shared this with you to read. Make a copy to change it.`)
    }
    const me = (await this.state())?.me
    if (existing) {
      const changed = (k: string) => (row[k] ?? null) !== (existing.data[k] ?? null)
      if (changed('signed_at')) throw new ShareRuleError(`Only ${name} can sign this.`)
      if ((changed('deleted_at') && existing.addedBy !== me) || changed('archived_at')) throw new ShareRuleError(`Only ${name} can remove this.`)
      // Its number is the owner's, whatever this screen calls it (C1).
      if ('code' in existing.data) row = { ...row, code: existing.data.code }
    } else if (kind === 'experiments') {
      const project = toProject(from.data)
      const inside = (await this.cache.list('experiments', { includeDeleted: true, shared: true })).filter((r) => r.data.project_id === project.id)
      row = { ...row, code: nextExperimentCode(project.code, inside.map((r) => toExperiment(r.data))) }
    }
    return { of: { owner: from.owner, ...(from.lab ? { lab: from.lab } : {}), shared: true, scope: 'shared' }, row }
  }

  /** An entry in a run you are on (V2.35.0), with your name. The server writes the name again. */
  private async signedEntry(run: LocalRecord, row: Row, owner: string): Promise<Row> {
    const s = await this.state()
    if (!s || !(await this.together()) || !s.edit.experiments.includes(String(run.data.experiment_ref))) throw new ShareRuleError(`${owner} shared this run with you to read.`)
    if (run.data.status === 'finished' || run.data.status === 'abandoned') throw new ShareRuleError(`${owner} has closed this run.`)
    return { ...row, body: { ...(row.body as object), by: s.me, by_name: await this.nameOf(s.me) } }
  }

  // ------------------------------------------------------------- your choices

  async send(to: string[], kind: Share['kind'], item: string | null, title: string, mode: Share['mode'], payload: unknown = null): Promise<number> {
    const n = Number(await this.remote.call('share_send', { p_to: to, p_kind: kind, p_item: item, p_title: title, p_mode: mode, p_payload: payload }))
    await this.refresh()
    return n
  }

  async answer(id: string, accept: boolean, into: string | null = null) {
    await this.remote.call('share_answer', { p_id: id, p_accept: accept, p_into: into })
    await this.refresh()
  }

  async stop(id: string) {
    await this.remote.call('share_stop', { p_id: id })
    await this.refresh()
  }

  /** Asks somebody to sign a signed experiment as a witness. */
  async askWitness(experiment: string, to: string, title: string) {
    await this.remote.call('witness_ask', { p_experiment: experiment, p_to: to, p_title: title })
    await this.refresh()
  }

  async answerWitness(id: string, sign: boolean) {
    await this.remote.call('witness_answer', { p_id: id, p_sign: sign })
    await this.refresh()
  }

  async withdrawWitness(id: string) {
    await this.remote.call('witness_withdraw', { p_id: id })
    await this.refresh()
  }

  // ------------------------------------------------------------- copies

  /**
   * Makes the copies you accepted, on the computer with your folder, because
   * they are yours and belong in it. Safe to do twice: the ids are always the
   * same, and what is there already is left alone.
   */
  async makeCopies(save: (kind: Kind, row: Row) => Promise<unknown>): Promise<number> {
    const due = ((await this.state())?.with_me ?? []).filter((s) => s.mode === 'copy' && s.state === 'accepted' && !s.copied_at)
    for (const s of due) {
      const payload = await this.remote.call('share_payload', { p_id: s.id })
      if (payload) {
        const all = async (kind: Kind, lab = false) => this.cache.list(kind, { lab, includeDeleted: !lab })
        const rows = await receive(s.id, payload, {
          projects: (await all('projects')).map((r) => toProject(r.data)),
          experiments: (await all('experiments')).map((r) => toExperiment(r.data)),
          have: { plasmids: await all('plasmids', true), primers: await all('primers', true) },
          into: s.into,
          fallback: `From ${await this.nameOf(s.person)}`,
        })
        for (const [kind, row] of rows) if (!(await this.cache.get(kind, row.id))) await save(kind, row)
      }
      await this.remote.call('share_copied', { p_id: s.id })
    }
    if (due.length) await this.refresh()
    return due.length
  }

  /** Where your copy of something is, once it has been made. */
  async copyPath(s: Share): Promise<string | null> {
    if (!s.item || !s.copied_at || s.kind === 'calendar') return null
    return `/${s.kind}s/${await copyId(s.id, s.item)}`
  }

  /** What must stay in the cloud, because somebody works on it with you: ids of projects, experiments and templates. */
  async inUse(): Promise<Set<string>> {
    const read = ((await this.together())?.asked_by_me ?? []).flatMap((w) => (w.state === 'asked' ? [w.experiment] : [])) // the witness has to be able to read it
    return new Set([...read, ...((await this.state())?.by_me ?? []).flatMap((s) => (s.mode === 'collaborate' && s.item && s.state !== 'declined' ? [s.item] : []))])
  }
}
