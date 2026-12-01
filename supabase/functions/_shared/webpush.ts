// Web Push, written against WebCrypto only, so it runs unchanged in the
// Supabase edge function (Deno) and in the tests (Node).
//
//   RFC 8291  Message encryption for Web Push (aes128gcm)
//   RFC 8292  VAPID: the server proves which app is sending
//
// Apple (iPhone home-screen apps), Google (Chrome), Microsoft (Edge on
// Windows) and Mozilla all accept exactly this; nothing here is vendor
// specific.

export interface PushSubscriptionKeys {
  endpoint: string
  /** The browser's public key, base64url (65 bytes uncompressed P-256). */
  p256dh: string
  /** The browser's auth secret, base64url (16 bytes). */
  auth: string
}

export interface VapidKeys {
  /** base64url, 65 bytes uncompressed P-256 point. Also given to the browser when it subscribes. */
  publicKey: string
  /** base64url, the 32-byte private scalar. */
  privateKey: string
  /** mailto: or https: contact for the push services. Apple requires one. */
  subject: string
}

// ------------------------------------------------------------------ base64url

export function b64url(bytes: Uint8Array): string {
  let s = ''
  for (const b of bytes) s += String.fromCharCode(b)
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

export function fromB64url(text: string): Uint8Array {
  const s = text.replace(/-/g, '+').replace(/_/g, '/')
  const bin = atob(s + '='.repeat((4 - (s.length % 4)) % 4))
  const out = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
  return out
}

const enc = new TextEncoder()

function concat(...parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0))
  let at = 0
  for (const p of parts) {
    out.set(p, at)
    at += p.length
  }
  return out
}

// TypeScript's DOM types want an ArrayBuffer-backed view; this keeps call sites short.
const buf = (u: Uint8Array) => u as Uint8Array<ArrayBuffer>

async function hmac(key: Uint8Array, data: Uint8Array): Promise<Uint8Array> {
  const k = await crypto.subtle.importKey('raw', buf(key), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  return new Uint8Array(await crypto.subtle.sign('HMAC', k, buf(data)))
}

// ------------------------------------------------------------------ keys

/** A new VAPID key pair, as the setup script prints it. */
export async function generateVapidKeys(): Promise<{ publicKey: string; privateKey: string }> {
  const pair = (await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify'])) as CryptoKeyPair
  const raw = new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey))
  const jwk = await crypto.subtle.exportKey('jwk', pair.privateKey)
  return { publicKey: b64url(raw), privateKey: jwk.d! }
}

function jwkFor(publicKey: string, privateKey?: string): JsonWebKey {
  const pub = fromB64url(publicKey)
  if (pub.length !== 65 || pub[0] !== 4) throw new Error('The VAPID public key must be 65 bytes, starting with 0x04')
  return { kty: 'EC', crv: 'P-256', x: b64url(pub.slice(1, 33)), y: b64url(pub.slice(33, 65)), ...(privateKey ? { d: privateKey } : {}), ext: true }
}

// ------------------------------------------------------------------ VAPID (RFC 8292)

/** The Authorization header value for one push service, valid for 12 hours. */
export async function vapidAuthorization(endpoint: string, keys: VapidKeys, now = new Date()): Promise<string> {
  const aud = new URL(endpoint).origin
  const header = b64url(enc.encode(JSON.stringify({ typ: 'JWT', alg: 'ES256' })))
  const claims = b64url(enc.encode(JSON.stringify({ aud, exp: Math.floor(now.getTime() / 1000) + 12 * 3600, sub: keys.subject })))
  const key = await crypto.subtle.importKey('jwk', jwkFor(keys.publicKey, keys.privateKey), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign'])
  // WebCrypto gives the raw r‖s signature, which is exactly what a JWS wants.
  const sig = new Uint8Array(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, buf(enc.encode(`${header}.${claims}`))))
  return `vapid t=${header}.${claims}.${b64url(sig)}, k=${keys.publicKey}`
}

// ------------------------------------------------------------------ encryption (RFC 8291)

const RECORD_SIZE = 4096

/** Encrypts a payload for one browser. Returns the request body (header + one record). */
export async function encryptPayload(payload: Uint8Array, sub: Pick<PushSubscriptionKeys, 'p256dh' | 'auth'>, opts: { salt?: Uint8Array; serverKeys?: CryptoKeyPair } = {}): Promise<Uint8Array> {
  const uaPublic = fromB64url(sub.p256dh)
  const authSecret = fromB64url(sub.auth)
  if (uaPublic.length !== 65) throw new Error('p256dh must be 65 bytes')
  if (authSecret.length < 16) throw new Error('auth must be 16 bytes')
  if (payload.length > RECORD_SIZE - 17 - 86) throw new Error('Push payload too large')

  const server = opts.serverKeys ?? ((await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits'])) as CryptoKeyPair)
  const asPublic = new Uint8Array(await crypto.subtle.exportKey('raw', server.publicKey))
  const uaKey = await crypto.subtle.importKey('raw', buf(uaPublic), { name: 'ECDH', namedCurve: 'P-256' }, false, [])
  const ecdhSecret = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: uaKey }, server.privateKey, 256))

  const prkKey = await hmac(authSecret, ecdhSecret)
  const ikm = await hmac(prkKey, concat(enc.encode('WebPush: info\0'), uaPublic, asPublic, new Uint8Array([1])))
  const salt = opts.salt ?? crypto.getRandomValues(new Uint8Array(16))
  const prk = await hmac(salt, ikm)
  const cek = (await hmac(prk, concat(enc.encode('Content-Encoding: aes128gcm\0'), new Uint8Array([1])))).slice(0, 16)
  const nonce = (await hmac(prk, concat(enc.encode('Content-Encoding: nonce\0'), new Uint8Array([1])))).slice(0, 12)

  const key = await crypto.subtle.importKey('raw', buf(cek), 'AES-GCM', false, ['encrypt'])
  // One record, so the padding delimiter is 0x02 ("last record").
  const cipher = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: buf(nonce) }, key, buf(concat(payload, new Uint8Array([2])))))

  const header = new Uint8Array(16 + 4 + 1 + asPublic.length)
  header.set(salt, 0)
  new DataView(header.buffer).setUint32(16, RECORD_SIZE)
  header[20] = asPublic.length
  header.set(asPublic, 21)
  return concat(header, cipher)
}

// ------------------------------------------------------------------ sending

/** Push services Axolotl will talk to. Anything else is refused, so a stored endpoint can't make the server call an arbitrary address. */
const PUSH_HOSTS = [/^fcm\.googleapis\.com$/, /^android\.googleapis\.com$/, /(^|\.)push\.apple\.com$/, /(^|\.)notify\.windows\.com$/, /(^|\.)push\.services\.mozilla\.com$/]

export function isPushEndpoint(endpoint: string): boolean {
  try {
    const u = new URL(endpoint)
    return u.protocol === 'https:' && !u.port && PUSH_HOSTS.some((h) => h.test(u.hostname))
  } catch {
    return false
  }
}

export interface SendResult {
  ok: boolean
  status: number
  /** The browser unsubscribed or the subscription expired: forget it. */
  gone: boolean
}

export interface SendOptions {
  /** Seconds the push service keeps trying if the device is offline. */
  ttl?: number
  urgency?: 'very-low' | 'low' | 'normal' | 'high'
  /** Replaces an undelivered message with the same topic (max 32 url-safe characters). */
  topic?: string
  fetch?: typeof fetch
}

export async function sendPush(sub: PushSubscriptionKeys, payload: unknown, keys: VapidKeys, opts: SendOptions = {}): Promise<SendResult> {
  if (!isPushEndpoint(sub.endpoint)) return { ok: false, status: 0, gone: true }
  const body = await encryptPayload(enc.encode(JSON.stringify(payload)), sub)
  const headers: Record<string, string> = {
    Authorization: await vapidAuthorization(sub.endpoint, keys),
    'Content-Encoding': 'aes128gcm',
    'Content-Type': 'application/octet-stream',
    TTL: String(opts.ttl ?? 3600),
    Urgency: opts.urgency ?? 'normal',
  }
  if (opts.topic) headers.Topic = opts.topic.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 32)
  const res = await (opts.fetch ?? fetch)(sub.endpoint, { method: 'POST', headers, body: buf(body) })
  return { ok: res.ok, status: res.status, gone: res.status === 404 || res.status === 410 }
}
