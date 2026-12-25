import type { Kind, Row } from '../../src/storage/kinds'
import { RemoteError, type CloudUsage, type ForeignRemote, type LabRemote, type LabState, type RemoteStore, type SharedRemote, type ShareState, type TogetherState, type ServerRow, type SyncPosition } from '../../src/storage/sync/remote'
import { as, type Db } from '../db/pg'

// A RemoteStore that talks SQL to PGlite as a signed-in user. It stands in for
// PostgREST so the sync engine runs against the real schema, triggers and RLS.

function toRemoteError(e: unknown): RemoteError {
  const err = e as { code?: string; message?: string }
  return new RemoteError(err.message ?? String(e), false)
}

export class PgliteRemote implements RemoteStore {
  online = true
  constructor(
    private db: Db,
    private userId: string,
  ) {}

  private run<T>(fn: () => Promise<T>) {
    if (!this.online) return Promise.reject(new RemoteError('Failed to fetch', true))
    const headers = this.scope ? JSON.stringify({ 'x-axolotl-scope': this.scope }) : ''
    return as(this.db, { user: this.userId, aal: 'aal2' }, async () => {
      await this.db.query(`select set_config('request.headers', $1, false)`, [headers])
      return fn()
    })
  }

  /** Set by the requests for others' rows, the way PostgREST passes on a request's headers. */
  private scope: 'lab' | 'shared' | null = null

  private foreign = (scope: 'lab' | 'shared'): ForeignRemote => ({
    upsert: (kind, row) => this.scoped(scope, () => this.write(kind, row, true)),
    insert: (kind, row) => this.scoped(scope, () => this.write(kind, row, false)),
    changesSince: (kind, me, after, limit) => this.scoped(scope, () => this.changes(kind, after, limit, me)),
    listIds: async (kind, me) => {
      const res = await this.scoped(scope, () => this.run(() => this.db.query<{ id: string }>(`select id::text as id from ${kind} where owner <> $1 order by id`, [me])))
      return res.rows.map((r) => r.id)
    },
    call: async <T>(fn: string, args: Record<string, unknown> = {}) => {
      const names = Object.keys(args)
      try {
        const res = await this.run(() => this.db.query<{ r: T }>(`select to_jsonb(${fn}(${names.map((k, i) => `${k} => $${i + 1}`).join(', ')})) as r`, Object.values(args)))
        return res.rows[0].r
      } catch (e) {
        throw e instanceof RemoteError ? e : toRemoteError(e)
      }
    },
  })

  shared: SharedRemote = { ...this.foreign('shared'), state: () => this.shared.call<ShareState>('share_state'), together: () => this.shared.call<TogetherState>('together_state') }

  lab: LabRemote = {
    ...this.foreign('lab'),
    state: () => this.lab.call<LabState>('lab_state'),
    saveProfile: async (me, patch) => {
      for (const [k, v] of Object.entries(patch)) await this.run(() => this.db.query(`update profiles set ${k} = $1 where id = $2`, [v, me]))
    },
    setActive: async (user, on) => void (await this.lab.call('admin_set_active', { p_user: user, p_on: on })),
  }

  private async scoped<T>(scope: 'lab' | 'shared', fn: () => Promise<T>): Promise<T> {
    this.scope = scope
    try {
      return await fn()
    } finally {
      this.scope = null
    }
  }

  private async write(kind: Kind, row: Row, upsert: boolean): Promise<ServerRow> {
    const cols = [...new Set([...Object.keys(row), 'owner'])]
    const list = cols.map((c) => `"${c}"`).join(', ')
    const conflict = upsert
      ? `on conflict (id) do update set (${list}) = row(${cols.map((c) => `excluded."${c}"`).join(', ')})`
      : ''
    const sql = `insert into ${kind} as t (${list}) select ${list} from jsonb_populate_record(null::${kind}, $1::jsonb) ${conflict} returning to_jsonb(t.*) as r`
    try {
      const res = await this.run(() => this.db.query<{ r: ServerRow }>(sql, [JSON.stringify({ ...row, owner: this.userId })]))
      return res.rows[0].r
    } catch (e) {
      if (!upsert && (e as { code?: string }).code === '23505') {
        const existing = await this.run(() => this.db.query<{ r: ServerRow }>(`select to_jsonb(t.*) as r from ${kind} t where id = $1`, [row.id]))
        if (existing.rows[0]) return existing.rows[0].r
      }
      if (e instanceof RemoteError) throw e
      throw toRemoteError(e)
    }
  }

  upsert(kind: Kind, row: Row) {
    return this.write(kind, row, true)
  }

  insert(kind: Kind, row: Row) {
    return this.write(kind, row, false)
  }

  async usage(): Promise<CloudUsage[]> {
    const res = await this.run(() => this.db.query<CloudUsage>('select kind, rows::int as rows, bytes::int as bytes from storage_usage()'))
    return res.rows
  }

  async purge(kind: Kind, id: string): Promise<void> {
    await this.run(() => this.db.query(`delete from ${kind} where id = $1`, [id]))
  }

  async purgeMany(kind: Kind, ids: string[]): Promise<void> {
    await this.run(() => this.db.query(`delete from ${kind} where id = any($1::uuid[])`, [ids]))
  }

  async listIds(kind: Kind): Promise<string[]> {
    const res = await this.run(() => this.db.query<{ id: string }>(`select id::text as id from ${kind} order by id`))
    return res.rows.map((r) => r.id)
  }

  changesSince(kind: Kind, after: SyncPosition | null, limit: number): Promise<ServerRow[]> {
    return this.changes(kind, after, limit)
  }

  private async changes(kind: Kind, after: SyncPosition | null, limit: number, notMine?: string): Promise<ServerRow[]> {
    const where = !after
      ? 'true'
      : after.id === ''
        ? `updated_at >= $1::timestamptz`
        : `(updated_at > $1::timestamptz or (updated_at = $1::timestamptz and id::text > $2))`
    const params = after ? [after.updatedAt, after.id, limit] : [null, null, limit]
    const res = await this.run(() =>
      this.db.query<{ r: ServerRow }>(
        `select to_jsonb(t.*) as r from ${kind} t where ${where} ${notMine ? `and owner <> '${notMine}'` : ''} and ($1::text is null or true) and ($2::text is null or true) order by updated_at, id::text limit $3`,
        params,
      ),
    )
    return res.rows.map((x) => x.r)
  }
}
