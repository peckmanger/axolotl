import type { LocalCache, LocalRecord } from '../cache'
import { LAB_KINDS, type Kind, type Row } from '../kinds'
import { stableStringify } from '../stable'
import type { LabRemote, LabState, SyncPosition } from './remote'

// Keeps this device's copy of the lab library (V2.32.0): the items labmates
// have shared, next to your own but never mixed with them. Your own sync does
// not know about any of this, and does not depend on it.
//
// One question per round: what does the library hold, kind by kind? Only the
// kinds whose count or newest change differ from what is here are fetched.

/** Where the last answer about your lab is kept, so the app knows it offline. */
export const LAB_STATE = 'lab:state'
/** For admins: who asks to join which lab, so the alert area can say so. */
export const LAB_WAITING = 'lab:waiting'
/** How often an admin's device asks. The answer also counts everyone's cloud use, so not every round. */
const WAITING_EVERY_MS = 10 * 60_000
const cursorKey = (kind: Kind) => `lab:cursor:${kind}`
const PAGE = 500
const OVERLAP_MS = 5000

export class LabRuleError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'LabRuleError'
  }
}

export interface Waiting {
  id: string
  name: string | null
  lab: string
}

export interface LabOwner {
  owner: string
  lab?: string
}

/** What a row hangs off, for the kinds whose owner follows their parent's. */
const PARENT: Partial<Record<Kind, { kind: Kind; key: string }>> = {
  reagent_lots: { kind: 'reagents', key: 'reagent_id' },
  culture_log: { kind: 'culture_lines', key: 'line_id' },
}

export class LabSync {
  private running: Promise<void> | null = null
  private askedWaiting = 0

  constructor(
    private cache: LocalCache,
    readonly remote: LabRemote,
  ) {}

  state(): Promise<LabState | undefined> {
    return this.cache.getMeta<LabState>(LAB_STATE)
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
    this.askedWaiting = 0
    await this.sync()
  }

  private async run() {
    const next = await this.remote.state()
    if (!next) return
    const before = await this.state()
    if ((before?.lab?.id ?? null) !== (next.lab?.id ?? null)) await this.forget()
    if (stableStringify(before) !== stableStringify(next)) await this.cache.setMeta(LAB_STATE, next)
    await this.waiting(next.admin).catch(() => undefined) // it asks again next round
    if (!next.lab) return
    for (const kind of LAB_KINDS) await this.pull(kind, next.me, next.kinds[kind] ?? { n: 0, latest: null })
  }

  private async waiting(admin: boolean) {
    if (admin && Date.now() - this.askedWaiting < WAITING_EVERY_MS) return
    const before = (await this.cache.getMeta<Waiting[]>(LAB_WAITING)) ?? []
    let next: Waiting[] = []
    if (admin) {
      const { people } = await this.remote.call<{ people: { id: string; name: string | null; wants: string | null; deactivated_at: string | null }[] }>('admin_overview')
      next = people.flatMap((p) => (p.wants && !p.deactivated_at ? [{ id: p.id, name: p.name, lab: p.wants }] : []))
      this.askedWaiting = Date.now()
    }
    if (stableStringify(before) !== stableStringify(next)) await this.cache.setMeta(LAB_WAITING, next)
  }

  /** Labmates' records of one kind that came from the server. */
  private async held(kind: Kind): Promise<LocalRecord[]> {
    return (await this.cache.list(kind, { includeDeleted: true, lab: true })).filter((r) => r.owner && r.lab && r.serverUpdatedAt)
  }

  private async pull(kind: Kind, me: string, there: { n: number; latest: string | null }) {
    const cursor = (await this.cache.getMeta<string>(cursorKey(kind))) ?? null
    if ((await this.held(kind)).length === there.n && (there.latest === null || there.latest === cursor)) return
    await this.fetch(kind, me, cursor)
    if ((await this.held(kind)).length === there.n) return
    // Something was taken out of the library, or put back with an old date.
    const ids = new Set(await this.remote.listIds(kind, me))
    for (const r of await this.held(kind)) if (!ids.has(r.id) && !r.dirty) await this.cache.letGo(kind, r.id, 'lab')
    if ((await this.held(kind)).length < ids.size) await this.fetch(kind, me, null)
  }

  private async fetch(kind: Kind, me: string, cursor: string | null) {
    let after: SyncPosition | null = cursor ? { updatedAt: new Date(Date.parse(cursor) - OVERLAP_MS).toISOString(), id: '' } : null
    for (;;) {
      const rows = await this.remote.changesSince(kind, me, after, PAGE)
      await this.cache.applyRemote(kind, rows, 'lab')
      if (!rows.length) return
      const last = rows[rows.length - 1]
      after = { updatedAt: last.updated_at, id: last.id }
      await this.cache.setMeta(cursorKey(kind), last.updated_at)
      if (rows.length < PAGE) return
    }
  }

  /** You changed labs, or left: the old lab's items go from this device. */
  private async forget() {
    for (const kind of LAB_KINDS) {
      for (const r of await this.cache.list(kind, { includeDeleted: true, lab: true })) if (r.owner) await this.cache.letGo(kind, r.id, 'lab')
      await this.cache.deleteMeta(cursorKey(kind))
    }
  }

  // ------------------------------------------------------------- saving

  /**
   * Whose this record is, when it is a labmate's: the record itself, or what
   * it hangs off (a lot of their reagent, a new version of their protocol).
   * Null means it is yours.
   */
  async ownerFor(kind: Kind, row: Row, existing?: LocalRecord): Promise<LabOwner | null> {
    if (existing) return existing.owner ? { owner: existing.owner, lab: existing.lab } : null
    const parent = PARENT[kind]
    let from: LocalRecord | undefined
    if (parent) from = await this.cache.get(parent.kind, String(row[parent.key]))
    else if (kind === 'protocol_versions') {
      const all = (await this.cache.list(kind, { includeDeleted: true, lab: true })).filter((r) => r.data.template_id === row.template_id)
      if (all.some((r) => !r.owner)) return null
      from = all[0]
    }
    return from?.owner ? { owner: from.owner, lab: from.lab } : null
  }

  /** Refuses here what the server would refuse, while there is still somebody to tell. */
  async checkEdit(row: Row, existing: LocalRecord | undefined, of: LabOwner) {
    const s = await this.state()
    if (s?.admin) return
    const name = s?.people.find((p) => p.id === of.owner)?.name ?? 'a labmate'
    if (s?.lab?.edit_rule === 'adder') throw new LabRuleError(`This is ${name}’s, and in your lab only whoever added an item edits it. Make a copy to change it.`)
    if (!existing || existing.addedBy === s?.me) return
    const removed = (k: string) => (row[k] ?? null) !== (existing.data[k] ?? null)
    if (removed('deleted_at') || removed('archived_at')) throw new LabRuleError(`This is ${name}’s. Only they or an admin can remove it.`)
  }

  // ------------------------------------------------------------- your choices

  /** Puts items in the lab library or takes them out. No ids: everything of that kind you have. */
  async share(kind: Kind, ids: string[], on: boolean): Promise<number> {
    return Number(await this.remote.call('share_with_lab', { p_kind: kind, p_ids: ids, p_on: on }))
  }
}
