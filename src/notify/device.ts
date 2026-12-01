import { DEFAULT_PREFS, readPrefs, type NotifyPrefs } from '../../supabase/functions/_shared/schedule.ts'
import { detectOs, type Os } from '../lib/platform'
import type { DeviceRecord, PushApi } from './pushApi'

// This device's identity and notification choices. Both live in
// localStorage, because they belong to the device, not to the account: the
// phone and the computer want different things. A copy goes to the server
// (the devices table) so the push function knows where to send what.

export type { NotifyPrefs }
const ID_KEY = 'axolotl:device-id'
const PREFS_KEY = 'axolotl:notify-prefs'
const NAME_KEY = 'axolotl:device-name'

function read(key: string): string | null {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}
function write(key: string, value: string) {
  try {
    localStorage.setItem(key, value)
  } catch {
    // private mode: kept for this session only
  }
}

export function deviceId(): string {
  let id = read(ID_KEY)
  if (!id) {
    id = crypto.randomUUID()
    write(ID_KEY, id)
  }
  return id
}

/** Phones get everything; a computer is mostly for the morning summary and timers it started itself. */
export function defaultPrefs(os: Os = detectOs()): NotifyPrefs {
  return os === 'ios' || os === 'android' ? { ...DEFAULT_PREFS } : { ...DEFAULT_PREFS, cultures: false, overnight: false }
}

export function loadPrefs(): NotifyPrefs {
  const raw = read(PREFS_KEY)
  if (!raw) return defaultPrefs()
  try {
    return readPrefs({ ...defaultPrefs(), ...JSON.parse(raw) })
  } catch {
    return defaultPrefs()
  }
}

export function savePrefs(p: NotifyPrefs) {
  write(PREFS_KEY, JSON.stringify(p))
}

function browserName(ua = navigator.userAgent): string {
  if (/Edg\//.test(ua)) return 'Edge'
  if (/Chrome\//.test(ua)) return 'Chrome'
  if (/Firefox\//.test(ua)) return 'Firefox'
  if (/Safari\//.test(ua)) return 'Safari'
  return 'Browser'
}

export function defaultName(os: Os = detectOs()): string {
  switch (os) {
    case 'ios':
      return /iPad/.test(navigator.userAgent) ? 'iPad' : 'iPhone'
    case 'mac':
      return `Mac · ${browserName()}`
    case 'windows':
      return `Windows PC · ${browserName()}`
    default:
      return `${os === 'other' ? 'Computer' : os[0].toUpperCase() + os.slice(1)} · ${browserName()}`
  }
}

export function deviceName(): string {
  return read(NAME_KEY) || defaultName()
}
export function setDeviceName(name: string) {
  write(NAME_KEY, name.trim().slice(0, 80))
}

// ------------------------------------------------------------------ push support

export type PushSupport =
  | { ok: true }
  /** iPhone: web push only works for an app added to the Home Screen (iOS 16.4+). */
  | { ok: false; reason: 'ios-not-installed' | 'unsupported' }

export function isStandalone(): boolean {
  try {
    return (navigator as unknown as { standalone?: boolean }).standalone === true || window.matchMedia('(display-mode: standalone)').matches
  } catch {
    return false
  }
}

export function pushSupport(os: Os = detectOs()): PushSupport {
  const hasApis = typeof navigator !== 'undefined' && 'serviceWorker' in navigator && typeof window !== 'undefined' && 'PushManager' in window && 'Notification' in window
  if (os === 'ios' && !isStandalone()) return { ok: false, reason: 'ios-not-installed' }
  return hasApis ? { ok: true } : { ok: false, reason: 'unsupported' }
}

export function permission(): NotificationPermission | 'unsupported' {
  return typeof window !== 'undefined' && 'Notification' in window ? Notification.permission : 'unsupported'
}

/** The browser wants the key as bytes. */
function keyBytes(b64url: string): Uint8Array<ArrayBuffer> {
  const s = b64url.replace(/-/g, '+').replace(/_/g, '/')
  const bin = atob(s + '='.repeat((4 - (s.length % 4)) % 4))
  const out = new Uint8Array(new ArrayBuffer(bin.length))
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
  return out
}

function toB64url(buf: ArrayBuffer | null): string | null {
  if (!buf) return null
  let s = ''
  for (const b of new Uint8Array(buf)) s += String.fromCharCode(b)
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

export function record(sub: PushSubscription | null, prefs: NotifyPrefs): DeviceRecord {
  return {
    id: deviceId(),
    name: deviceName(),
    platform: detectOs(),
    timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
    prefs: { ...prefs },
    push_endpoint: sub?.endpoint ?? null,
    push_p256dh: sub ? toB64url(sub.getKey('p256dh')) : null,
    push_auth: sub ? toB64url(sub.getKey('auth')) : null,
    last_seen_at: new Date().toISOString(),
    deleted_at: null,
  }
}

async function registration(): Promise<ServiceWorkerRegistration | null> {
  if (!('serviceWorker' in navigator)) return null
  return (await navigator.serviceWorker.getRegistration()) ?? null
}

export async function currentSubscription(): Promise<PushSubscription | null> {
  try {
    return (await (await registration())?.pushManager.getSubscription()) ?? null
  } catch {
    return null
  }
}

export class PushSetupError extends Error {}

/**
 * Turns push on for this device: asks permission (must run from a tap),
 * subscribes with the server's key, and tells the server where to send.
 */
export async function enablePush(api: PushApi, prefs: NotifyPrefs): Promise<void> {
  const support = pushSupport()
  if (!support.ok) throw new PushSetupError(support.reason === 'ios-not-installed' ? 'Open Axolotl from its Home Screen icon first.' : 'This browser cannot receive push notifications.')
  const perm = await Notification.requestPermission()
  if (perm !== 'granted') throw new PushSetupError('Notifications are blocked for Axolotl. Allow them in the settings below, then try again.')
  const key = await api.publicKey()
  if (!key) throw new PushSetupError('The server is not set up for push yet (SETUP.md, Part 15). Alerts still sound while Axolotl is open.')
  const reg = (await navigator.serviceWorker.ready) as ServiceWorkerRegistration
  let sub = await reg.pushManager.getSubscription()
  // A subscription made with another key (keys were changed) can't be used.
  const subKey = sub?.options?.applicationServerKey ? toB64url(sub.options.applicationServerKey as ArrayBuffer) : null
  if (sub && subKey && subKey !== key) {
    await sub.unsubscribe()
    sub = null
  }
  sub ??= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(key) })
  await api.saveDevice(record(sub, prefs))
}

export async function disablePush(api: PushApi, prefs: NotifyPrefs): Promise<void> {
  const sub = await currentSubscription()
  await sub?.unsubscribe().catch(() => undefined)
  await api.saveDevice(record(null, prefs))
}

/** On start and after a change of settings: keep the server's copy of this device current. */
export async function refreshDevice(api: PushApi, prefs: NotifyPrefs): Promise<void> {
  const sub = await currentSubscription()
  if (!sub) return
  await api.saveDevice(record(sub, prefs))
}
