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

export function createSupabaseRemote(supabase: SupabaseClient): RemoteStore {
  return {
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
