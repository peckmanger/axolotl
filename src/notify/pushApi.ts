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
      const { error } = await supabase.from('devices').upsert(d, { onConflict: 'id' })
      if (error) throw new Error(error.message)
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
      const { error } = await supabase.from('push_jobs').upsert(jobs, { onConflict: 'id' })
      if (error) throw new Error(error.message)
    },
  }
}
