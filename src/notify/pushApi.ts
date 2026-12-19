import type { SupabaseClient } from '@supabase/supabase-js'

// What the app needs from the server for notifications. Supabase in
// production; in demo mode there is no server, so push is unavailable and
// only the in-app alarms work.

export interface DeviceRecord {
  id: string
  name: string
  platform: string
  timezone: string
  prefs: Record<string, unknown>
  push_endpoint: string | null
  push_p256dh: string | null
  push_auth: string | null
  last_seen_at: string
  deleted_at?: string | null
}

export interface PushJob {
  id: string
  fire_at: string
  title: string
  body: string
  url: string
  cancelled: boolean
}

export interface PushApi {
  /** The server's VAPID public key, or null when push is not set up (or in demo mode). */
  publicKey(): Promise<string | null>
  saveDevice(d: DeviceRecord): Promise<void>
  /** Asks the server to send a test notification to this device. */
  test(deviceId: string): Promise<{ ok: boolean; error?: string }>
  saveJobs(jobs: PushJob[]): Promise<void>
}

export const noPush: PushApi = {
  publicKey: async () => null,
  saveDevice: async () => undefined,
  test: async () => ({ ok: false, error: 'Push needs the Supabase server. In demo mode, alerts only sound while Axolotl is open.' }),
  saveJobs: async () => undefined,
}

export function createSupabasePush(supabase: SupabaseClient): PushApi {
  let key: Promise<string | null> | null = null
  return {
    publicKey() {
      key ??= supabase.functions
        .invoke<{ publicKey?: string }>('push/key', { method: 'GET' })
        .then(({ data, error }) => (error ? null : (data?.publicKey ?? null)))
        .catch(() => null)
        .then((k) => {
          if (!k) key = null // try again next time: the function may be deployed by then
          return k
        })
      return key
    },
    async saveDevice(d) {
      await saveById(supabase, 'devices', d)
    },
    async test(deviceId) {
      const { data, error } = await supabase.functions.invoke<{ ok: boolean; error?: string }>('push/test', { body: { deviceId } })
      if (error) {
        let message = error.message
        try {
          const body = await (error as { context?: Response }).context?.json()
          if (body?.error) message = body.error
        } catch {
          // keep the generic message
        }
        return { ok: false, error: message }
      }
      return data ?? { ok: false }
    },
    async saveJobs(jobs) {
      if (!jobs.length) return
      for (const job of jobs) await saveById(supabase, 'push_jobs', job)
    },
  }
}

/**
 * Saves one row by id without an upsert. An upsert through the API becomes
 * `insert … on conflict (id) do update set id = excluded.id, …`, and Postgres
 * wants the right to *update* every column in that list, id included. The
 * devices and push_jobs tables only let you update the columns that may
 * change, so the upsert was refused with "permission denied for table
 * devices" (V2.0.1, seen on the iPhone when turning notifications on).
 * Updating first and inserting only when nothing was there needs no extra
 * rights and no change to the database.
 */
export async function saveById<T extends { id: string }>(supabase: SupabaseClient, table: 'devices' | 'push_jobs', row: T): Promise<void> {
  const { id, ...rest } = row as { id: string } & Record<string, unknown>
  const updated = await supabase.from(table).update(rest).eq('id', id).select('id')
  if (updated.error) throw new Error(updated.error.message)
  if (updated.data?.length) return
  const inserted = await supabase.from(table).insert(row)
  if (!inserted.error) return
  // Written by another tab in between: it is there now, so update it.
  if (inserted.error.code === '23505') {
    const again = await supabase.from(table).update(rest).eq('id', id)
    if (again.error) throw new Error(again.error.message)
    return
  }
  throw new Error(inserted.error.message)
}
