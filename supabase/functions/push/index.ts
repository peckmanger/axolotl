// Edge function: Web Push for Axolotl (roadmap step 6).
//
//   GET  /push/key     the VAPID public key, for the browser to subscribe with
//   POST /push/test    (signed in) send a test notification to one of your devices
//   POST /push/tick    (scheduler) send timer notifications that are due
//   POST /push/digest  (scheduler) morning summaries and evening checks
//
// Deploy without Supabase's JWT check, because the scheduler calls it with a
// secret instead of a user's token; every route checks for itself:
//   npx supabase functions deploy push --no-verify-jwt --use-api --project-ref <ref>
//
// Secrets (SETUP.md Part 15): VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT.
// SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are provided by Supabase.
import { createClient } from 'npm:@supabase/supabase-js@2'
import { sendPush, isPushEndpoint, type VapidKeys } from '../_shared/webpush.ts'
import { runDigest, runTick, type DeviceRow, type PushStore, type Sender } from '../_shared/pushRun.ts'

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
}
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } })

const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
  auth: { persistSession: false, autoRefreshToken: false },
})

function vapid(): VapidKeys | null {
  const publicKey = Deno.env.get('VAPID_PUBLIC_KEY')
  const privateKey = Deno.env.get('VAPID_PRIVATE_KEY')
  if (!publicKey || !privateKey) return null
  return { publicKey, privateKey, subject: Deno.env.get('VAPID_SUBJECT') || 'mailto:axolotl@example.invalid' }
}

const store: PushStore = {
  async claimDueJobs(until) {
    const { data, error } = await admin
      .from('push_jobs')
      .update({ sent_at: new Date().toISOString() })
      .is('sent_at', null)
      .eq('cancelled', false)
      .lte('fire_at', until.toISOString())
      .select('id, owner, fire_at, title, body, url')
    if (error) throw error
    return data ?? []
  },
  async devicesOf(owners) {
    let q = admin
      .from('devices')
      .select('id, owner, timezone, prefs, push_endpoint, push_p256dh, push_auth, last_morning_on, last_evening_on')
      .is('deleted_at', null)
      .not('push_endpoint', 'is', null)
    if (owners !== 'all') q = q.in('owner', owners)
    const { data, error } = await q
    if (error) throw error
    return (data ?? []) as DeviceRow[]
  },
  async tasksDue(owner, day) {
    const { data, error } = await admin.from('tasks').select('title, due, done, deleted_at').eq('owner', owner).eq('done', false).is('deleted_at', null).lte('due', day)
    if (error) throw error
    return data ?? []
  },
  async cultures(owner) {
    const lines = await admin
      .from('culture_lines')
      .select('id, name, status, thawed_on, blood_every_days, medium_every_days, blood_expires_on, medium_expires_on')
      .eq('owner', owner)
      .eq('status', 'active')
      .is('deleted_at', null)
    if (lines.error) throw lines.error
    const ids = (lines.data ?? []).map((l) => l.id)
    if (!ids.length) return { lines: [], logs: [] }
    const since = new Date(Date.now() - 120 * 86_400_000).toISOString()
    const logs = await admin.from('culture_log').select('line_id, kind, at, deleted_at').eq('owner', owner).in('line_id', ids).in('kind', ['blood', 'medium', 'split']).gte('at', since).is('deleted_at', null)
    if (logs.error) throw logs.error
    // Their working days, so blood due on a day off is asked for the working day before.
    const hours = await admin.from('user_settings').select('value').eq('owner', owner).eq('key', 'working_hours').is('deleted_at', null).maybeSingle()
    const days = (hours.data?.value as { days?: unknown } | null)?.days
    const workDays = Array.isArray(days) ? days.filter((d): d is number => Number.isInteger(d) && d >= 0 && d <= 6) : undefined
    return { lines: lines.data ?? [], logs: logs.data ?? [], workDays }
  },
  async openRuns(owner) {
    const { data, error } = await admin.from('runs').select('status, started_at, deleted_at, name:protocol_snapshot->>name').eq('owner', owner).in('status', ['running', 'paused']).is('deleted_at', null)
    if (error) throw error
    return (data ?? []).map((r) => ({ ...r, name: String(r.name ?? 'A run') }))
  },
  async markSent(deviceId, which, day) {
    const { error } = await admin.from('devices').update(which === 'morning' ? { last_morning_on: day } : { last_evening_on: day }).eq('id', deviceId)
    if (error) throw error
  },
  async forgetSubscription(deviceId) {
    await admin.from('devices').update({ push_endpoint: null, push_p256dh: null, push_auth: null, push_failed_at: new Date().toISOString() }).eq('id', deviceId)
  },
}

function sender(keys: VapidKeys): Sender {
  return async (device, message, opts) => {
    const r = await sendPush({ endpoint: device.push_endpoint!, p256dh: device.push_p256dh!, auth: device.push_auth! }, message, keys, opts)
    if (!r.ok && !r.gone) console.error(`push to ${new URL(device.push_endpoint!).hostname} failed: ${r.status}`)
    return r
  }
}

async function fromScheduler(req: Request): Promise<boolean> {
  const secret = req.headers.get('x-axolotl-cron') ?? ''
  if (secret.length < 32) return false
  const { data, error } = await admin.rpc('axolotl_push_secret_ok', { candidate: secret })
  return !error && data === true
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  const route = new URL(req.url).pathname.split('/').filter(Boolean).pop()
  const keys = vapid()

  if (route === 'key' && req.method === 'GET') {
    return keys ? json({ publicKey: keys.publicKey }) : json({ error: 'VAPID keys are not set (SETUP.md Part 15)' }, 503)
  }
  if (!keys) return json({ error: 'VAPID keys are not set (SETUP.md Part 15)' }, 503)
  if (req.method !== 'POST') return json({ error: 'not found' }, 404)

  if (route === 'tick' || route === 'digest') {
    if (!(await fromScheduler(req))) return json({ error: 'unauthorised' }, 401)
    const result = route === 'tick' ? await runTick(store, sender(keys)) : await runDigest(store, sender(keys))
    return json({ ok: true, ...result })
  }

  if (route === 'test') {
    const jwt = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '')
    const { data: userData, error: userError } = await admin.auth.getUser(jwt)
    if (userError || !userData.user) return json({ error: 'unauthorised' }, 401)
    const { deviceId } = (await req.json().catch(() => ({}))) as { deviceId?: string }
    const { data: device } = await admin
      .from('devices')
      .select('id, owner, timezone, prefs, push_endpoint, push_p256dh, push_auth, last_morning_on, last_evening_on')
      .eq('id', deviceId ?? '')
      .eq('owner', userData.user.id)
      .maybeSingle()
    if (!device?.push_endpoint || !isPushEndpoint(device.push_endpoint)) return json({ error: 'This device has no push subscription yet' }, 400)
    const r = await sender(keys)(device as DeviceRow, { kind: 'test', title: 'Axolotl notifications work', body: 'This came from the server, so it arrives even when Axolotl is closed.', url: '/settings', tag: 'test' }, { urgency: 'high', ttl: 300 })
    if (r.gone) await store.forgetSubscription(device.id)
    return json({ ok: r.ok, gone: r.gone }, r.ok ? 200 : 502)
  }

  return json({ error: 'not found' }, 404)
})
