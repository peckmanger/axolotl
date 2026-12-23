import type { SupabaseClient } from '@supabase/supabase-js'
import type { Kind, Row } from '../kinds'

export type ServerRow = Record<string, unknown> & { id: string; updated_at: string }

/** One table's share of the cloud. */
export interface CloudUsage {
  kind: string
  rows: number
  bytes: number
}

/** Keyset position for paging: rows strictly after (updatedAt, id). */
export interface SyncPosition {
  updatedAt: string
  id: string
}

/** What the sync engine needs from the server. */
export interface RemoteStore {
  upsert(kind: Kind, row: Row): Promise<ServerRow>
  /** Append-only insert. Inserting the same id again must succeed (retries are normal). */
  insert(kind: Kind, row: Row): Promise<ServerRow>
  /** Rows after the (updated_at, id) position, ordered by updated_at then id. */
  changesSince(kind: Kind, after: SyncPosition | null, limit: number): Promise<ServerRow[]>
  /** Removes a row for good. Only a deliberate purge uses this. */
  purge(kind: Kind, id: string): Promise<void>
  /** Removes rows from the cloud only, because the Mac folder keeps them (offloading). */
  purgeMany(kind: Kind, ids: string[]): Promise<void>
  /** Every id the server holds for this kind. The phone uses it to drop what the cloud gave up. */
  listIds(kind: Kind): Promise<string[]>
  /**
   * How much of the cloud this account is using, table by table (V2.30.0).
   * Optional: a server that cannot answer simply does not, and Settings says
   * so rather than guessing.
   */
  usage?(): Promise<CloudUsage[]>
  /** The lab library and the people in it (V2.32.0). Missing where there is no lab, as in the demo. */
  lab?: LabRemote
}

/** What the server says about your lab: see lab_state() in the labs migration. */
export interface LabState {
  me: string
  name: string | null
  admin: boolean
  lab: { id: string; name: string; edit_rule: 'everyone' | 'adder' } | null
  auto: string[]
  labs: { id: string; name: string }[]
  wants: string | null
  people: { id: string; name: string | null; avatar: { animal: string; colour: string } | null; lab: string | null }[]
  /** Per kind: how many of the lab's items are not yours, and when the newest changed. */
  kinds: Record<string, { n: number; latest: string | null }>
}

/**
 * The lab's side of the server. Requests here say that they want the lab's
 * items; everything on RemoteStore only ever sees your own.
 */
export interface LabRemote {
  /** Null when the server does not have labs yet (the SQL has not been run). */
  state(): Promise<LabState | null>
  upsert(kind: Kind, row: Row): Promise<ServerRow>
  /** Labmates' rows, never your own. */
  changesSince(kind: Kind, me: string, after: SyncPosition | null, limit: number): Promise<ServerRow[]>
  listIds(kind: Kind, me: string): Promise<string[]>
  /** One of the labs migration's functions, by name. */
  call<T = unknown>(fn: string, args?: Record<string, unknown>): Promise<T>
  /** Your own name and picture, as others see them, and the lab you ask to join. */
  saveProfile(me: string, patch: { display_name?: string | null; avatar?: { animal: string; colour: string }; wants_lab?: string | null }): Promise<void>
  /** Stops or allows signing in, which only the server function may do. */
  setActive(userId: string, on: boolean): Promise<void>
}

export class RemoteError extends Error {
  constructor(
    message: string,
    /** Network trouble or an expired token: try again later. Otherwise the server said no. */
    public retryable: boolean,
  ) {
    super(message)
    this.name = 'RemoteError'
  }
}

interface PgError {
  code?: string
  message?: string
  status?: number
}

function toRemoteError(e: unknown, status?: number): RemoteError {
  const err = (e ?? {}) as PgError
  const msg = err.message ?? String(e)
  const s = status ?? err.status ?? 0
  const networkish = e instanceof TypeError || /fetch|network|timeout/i.test(msg)
  const retryable = networkish || s === 0 || s === 401 || s === 408 || s === 429 || s >= 500 || err.code === 'PGRST301'
  return new RemoteError(msg, retryable)
}

const LAB_HEADER = 'x-axolotl-scope'

function createLabRemote(supabase: SupabaseClient): LabRemote {
  const PAGE = 1000
  return {
    async state() {
      const { data, error, status } = await supabase.rpc('lab_state')
      // PGRST202: no such function. The app is newer than the database.
      if (error?.code === 'PGRST202') return null
      if (error) throw toRemoteError(error, status)
      return data as LabState
    },

    async upsert(kind, row) {
      const { data, error, status } = await supabase.from(kind).upsert(row, { onConflict: 'id' }).select().single().setHeader(LAB_HEADER, 'lab')
      if (error) throw toRemoteError(error, status)
      return data as ServerRow
    },

    async changesSince(kind, me, after, limit) {
      let q = supabase.from(kind).select().neq('owner', me).order('updated_at', { ascending: true }).order('id').limit(limit).setHeader(LAB_HEADER, 'lab')
      if (after && after.id === '') q = q.gte('updated_at', after.updatedAt)
      else if (after) q = q.or(`updated_at.gt.${after.updatedAt},and(updated_at.eq.${after.updatedAt},id.gt.${after.id})`)
      const { data, error, status } = await q
      if (error) throw toRemoteError(error, status)
      return (data ?? []) as ServerRow[]
    },

    async listIds(kind, me) {
      const out: string[] = []
      for (let from = 0; ; from += PAGE) {
        const { data, error, status } = await supabase.from(kind).select('id').neq('owner', me).order('id').range(from, from + PAGE - 1).setHeader(LAB_HEADER, 'lab')
        if (error) throw toRemoteError(error, status)
        const rows = (data ?? []) as { id: string }[]
        out.push(...rows.map((r) => r.id))
        if (rows.length < PAGE) return out
      }
    },

    async call<T>(fn: string, args: Record<string, unknown> = {}) {
      const { data, error, status } = await supabase.rpc(fn, args)
      if (error) throw toRemoteError(error, status)
      return data as T
    },

    async saveProfile(me, patch) {
      const { error, status } = await supabase.from('profiles').update(patch).eq('id', me)
      if (error) throw toRemoteError(error, status)
    },

    async setActive(userId, on) {
      const { data, error } = await supabase.functions.invoke('people', { body: { action: on ? 'reactivate' : 'deactivate', user: userId } })
      if (error || !data?.ok) throw new RemoteError('The server function could not be reached. Check that “Deploy the server functions” has run on GitHub (SETUP.md, Part 28).', false)
    },
  }
}

export function createSupabaseRemote(supabase: SupabaseClient): RemoteStore {
  return {
    lab: createLabRemote(supabase),

    async upsert(kind, row) {
      const { data, error, status } = await supabase.from(kind).upsert(row, { onConflict: 'id' }).select().single()
      if (error) throw toRemoteError(error, status)
      return data as ServerRow
    },

    async purge(kind, id) {
      const { error, status } = await supabase.from(kind).delete().eq('id', id)
      if (error) throw toRemoteError(error, status)
    },

    async purgeMany(kind, ids) {
      for (let i = 0; i < ids.length; i += 100) {
        const { error, status } = await supabase.from(kind).delete().in('id', ids.slice(i, i + 100))
        if (error) throw toRemoteError(error, status)
      }
    },

    async listIds(kind) {
      const out: string[] = []
      const PAGE = 1000
      for (let from = 0; ; from += PAGE) {
        const { data, error, status } = await supabase.from(kind).select('id').order('id').range(from, from + PAGE - 1)
        if (error) throw toRemoteError(error, status)
        const rows = (data ?? []) as { id: string }[]
        out.push(...rows.map((r) => r.id))
        if (rows.length < PAGE) return out
      }
    },

    async insert(kind, row) {
      const { data, error, status } = await supabase.from(kind).insert(row).select().single()
      if (!error) return data as ServerRow
      if (error.code === '23505') {
        // Already there: an earlier attempt reached the server but the reply was lost.
        const existing = await supabase.from(kind).select().eq('id', row.id).single()
        if (!existing.error) return existing.data as ServerRow
      }
      throw toRemoteError(error, status)
    },

    async usage() {
      const { data, error, status } = await supabase.rpc('storage_usage')
      if (error) throw toRemoteError(error, status)
      return ((data ?? []) as { kind: string; rows: number | string; bytes: number | string }[]).map((r) => ({
        kind: String(r.kind),
        rows: Number(r.rows) || 0,
        bytes: Number(r.bytes) || 0,
      }))
    },

    async changesSince(kind, after, limit) {
      let q = supabase.from(kind).select().order('updated_at', { ascending: true }).order('id').limit(limit)
      if (after && after.id === '') q = q.gte('updated_at', after.updatedAt)
      else if (after) q = q.or(`updated_at.gt.${after.updatedAt},and(updated_at.eq.${after.updatedAt},id.gt.${after.id})`)
      const { data, error, status } = await q
      if (error) throw toRemoteError(error, status)
      return (data ?? []) as ServerRow[]
    },
  }
}
