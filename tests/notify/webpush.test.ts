import { b64url, encryptPayload, fromB64url, generateVapidKeys, isPushEndpoint, sendPush, vapidAuthorization, type VapidKeys } from '../../supabase/functions/_shared/webpush'

// The encryption and the VAPID token are checked against the spec by
// decrypting with a browser's own key pair: if the app can read back what the
// server wrote, a real browser can too (RFC 8291 §3.1, RFC 8292 §2).

const enc = new TextEncoder()
const dec = new TextDecoder()

async function browserKeys() {
  const pair = (await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits'])) as CryptoKeyPair
  const raw = new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey))
  return { pair, p256dh: b64url(raw), auth: b64url(crypto.getRandomValues(new Uint8Array(16))) }
}

function concat(...parts: Uint8Array[]) {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0))
  let at = 0
  for (const p of parts) {
    out.set(p, at)
    at += p.length
  }
  return out
}

// TypeScript wants an ArrayBuffer-backed view for WebCrypto.
const bytes = (u: Uint8Array) => u as Uint8Array<ArrayBuffer>

const hmac = async (key: Uint8Array, data: Uint8Array) =>
  new Uint8Array(await crypto.subtle.sign('HMAC', await crypto.subtle.importKey('raw', bytes(key), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']), bytes(data)))

/** The browser's half of RFC 8291: read the header, derive the same key, decrypt. */
async function decryptAsBrowser(body: Uint8Array, keys: Awaited<ReturnType<typeof browserKeys>>) {
  const salt = body.slice(0, 16)
  const keyLength = body[20]
  const asPublic = body.slice(21, 21 + keyLength)
  const cipher = body.slice(21 + keyLength)
  const uaPublic = new Uint8Array(await crypto.subtle.exportKey('raw', keys.pair.publicKey))
  const serverKey = await crypto.subtle.importKey('raw', bytes(asPublic), { name: 'ECDH', namedCurve: 'P-256' }, false, [])
  const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: serverKey }, keys.pair.privateKey, 256))
  const prkKey = await hmac(fromB64url(keys.auth), shared)
  const ikm = await hmac(prkKey, concat(enc.encode('WebPush: info\0'), uaPublic, asPublic, new Uint8Array([1])))
  const prk = await hmac(salt, ikm)
  const cek = (await hmac(prk, concat(enc.encode('Content-Encoding: aes128gcm\0'), new Uint8Array([1])))).slice(0, 16)
  const nonce = (await hmac(prk, concat(enc.encode('Content-Encoding: nonce\0'), new Uint8Array([1])))).slice(0, 12)
  const plain = new Uint8Array(
    await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes(nonce) }, await crypto.subtle.importKey('raw', bytes(cek), 'AES-GCM', false, ['decrypt']), bytes(cipher)),
  )
  // The last byte is the padding delimiter, 0x02 for a final record.
  expect(plain[plain.length - 1]).toBe(2)
  return dec.decode(plain.slice(0, -1))
}

describe('base64url', () => {
  it('survives a round trip, with no padding and no + or /', () => {
    const bytes = crypto.getRandomValues(new Uint8Array(65))
    const text = b64url(bytes)
    expect(text).not.toMatch(/[+/=]/)
    expect([...fromB64url(text)]).toEqual([...bytes])
  })
})

describe('encryption (RFC 8291)', () => {
  it('a browser can decrypt what the server sends', async () => {
    const keys = await browserKeys()
    const body = await encryptPayload(enc.encode('{"title":"Timer is done"}'), keys)
    expect(await decryptAsBrowser(body, keys)).toBe('{"title":"Timer is done"}')
  })

  it('puts the record size and the server key in the header', async () => {
    const keys = await browserKeys()
    const body = await encryptPayload(enc.encode('x'), keys)
    expect(new DataView(body.buffer, body.byteOffset).getUint32(16)).toBe(4096)
    expect(body[20]).toBe(65)
  })

  it('uses a new salt and server key each time, so the same text never ciphers the same way', async () => {
    const keys = await browserKeys()
    const a = await encryptPayload(enc.encode('same'), keys)
    const b = await encryptPayload(enc.encode('same'), keys)
    expect(b64url(a)).not.toBe(b64url(b))
  })

  it('refuses keys of the wrong size and payloads that are too big', async () => {
    const keys = await browserKeys()
    await expect(encryptPayload(enc.encode('x'), { ...keys, p256dh: b64url(new Uint8Array(32)) })).rejects.toThrow(/65 bytes/)
    await expect(encryptPayload(enc.encode('x'), { ...keys, auth: b64url(new Uint8Array(4)) })).rejects.toThrow(/16 bytes/)
    await expect(encryptPayload(new Uint8Array(4000), keys)).rejects.toThrow(/too large/)
  })
})

describe('VAPID (RFC 8292)', () => {
  let keys: VapidKeys

  beforeAll(async () => {
    const pair = await generateVapidKeys()
    keys = { ...pair, subject: 'mailto:paul@example.org' }
  })

  it('signs a token the push service can verify, for its own origin only', async () => {
    const header = await vapidAuthorization('https://web.push.apple.com/abc123', keys, new Date('2026-12-01T12:00:00Z'))
    const [, token, publicKey] = /^vapid t=([^,]+), k=(.+)$/.exec(header)!
    const [h, c, sig] = token.split('.')
    expect(JSON.parse(dec.decode(fromB64url(h)))).toEqual({ typ: 'JWT', alg: 'ES256' })
    expect(JSON.parse(dec.decode(fromB64url(c)))).toEqual({ aud: 'https://web.push.apple.com', exp: Math.floor(Date.parse('2026-12-01T12:00:00Z') / 1000) + 43200, sub: 'mailto:paul@example.org' })
    expect(publicKey).toBe(keys.publicKey)

    const pub = fromB64url(keys.publicKey)
    const verifyKey = await crypto.subtle.importKey(
      'jwk',
      { kty: 'EC', crv: 'P-256', x: b64url(pub.slice(1, 33)), y: b64url(pub.slice(33)), ext: true },
      { name: 'ECDSA', namedCurve: 'P-256' },
      false,
      ['verify'],
    )
    expect(await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, verifyKey, bytes(fromB64url(sig)), enc.encode(`${h}.${c}`))).toBe(true)
  })

  it('refuses a public key that is not a P-256 point', async () => {
    await expect(vapidAuthorization('https://fcm.googleapis.com/x', { ...keys, publicKey: b64url(new Uint8Array(64)) })).rejects.toThrow(/65 bytes/)
  })
})

describe('sending', () => {
  it('accepts the real push services and nothing else', () => {
    expect(isPushEndpoint('https://web.push.apple.com/abc')).toBe(true)
    expect(isPushEndpoint('https://fcm.googleapis.com/fcm/send/abc')).toBe(true)
    expect(isPushEndpoint('https://par02p.notify.windows.com/w/?token=x')).toBe(true)
    expect(isPushEndpoint('https://updates.push.services.mozilla.com/wpush/v2/abc')).toBe(true)
    // A stored endpoint must never be able to point the server somewhere else.
    expect(isPushEndpoint('http://web.push.apple.com/abc')).toBe(false)
    expect(isPushEndpoint('https://web.push.apple.com.evil.test/abc')).toBe(false)
    expect(isPushEndpoint('https://169.254.169.254/latest/meta-data')).toBe(false)
    expect(isPushEndpoint('https://fcm.googleapis.com:8080/x')).toBe(false)
    expect(isPushEndpoint('not a url')).toBe(false)
  })

  it('posts the encrypted body with the headers a push service needs', async () => {
    const pair = await generateVapidKeys()
    const keys: VapidKeys = { ...pair, subject: 'mailto:paul@example.org' }
    const browser = await browserKeys()
    let seen: { url: string; init: RequestInit } | null = null
    const fakeFetch = (async (url: string, init: RequestInit) => {
      seen = { url, init }
      return new Response('', { status: 201 })
    }) as unknown as typeof fetch

    const result = await sendPush({ endpoint: 'https://web.push.apple.com/abc', p256dh: browser.p256dh, auth: browser.auth }, { title: 'Hi' }, keys, {
      fetch: fakeFetch,
      ttl: 600,
      urgency: 'high',
      topic: 'timer:4f3a/b',
    })

    expect(result).toEqual({ ok: true, status: 201, gone: false })
    const headers = seen!.init.headers as Record<string, string>
    expect(headers['Content-Encoding']).toBe('aes128gcm')
    expect(headers.TTL).toBe('600')
    expect(headers.Urgency).toBe('high')
    expect(headers.Topic).toBe('timer4f3ab') // only url-safe characters survive
    expect(headers.Authorization).toMatch(/^vapid t=/)
    expect(await decryptAsBrowser(new Uint8Array(seen!.init.body as ArrayBuffer), browser)).toBe('{"title":"Hi"}')
  })

  it('reports a subscription the browser has dropped, so it can be forgotten', async () => {
    const pair = await generateVapidKeys()
    const browser = await browserKeys()
    const gone = (async () => new Response('', { status: 410 })) as unknown as typeof fetch
    const r = await sendPush({ endpoint: 'https://fcm.googleapis.com/x', p256dh: browser.p256dh, auth: browser.auth }, {}, { ...pair, subject: 'mailto:a@b.c' }, { fetch: gone })
    expect(r).toEqual({ ok: false, status: 410, gone: true })
  })

  it('never calls an endpoint that is not a push service', async () => {
    const pair = await generateVapidKeys()
    const browser = await browserKeys()
    const never = (() => {
      throw new Error('must not be called')
    }) as unknown as typeof fetch
    expect(await sendPush({ endpoint: 'https://evil.test/x', p256dh: browser.p256dh, auth: browser.auth }, {}, { ...pair, subject: 'mailto:a@b.c' }, { fetch: never })).toEqual({
      ok: false,
      status: 0,
      gone: true,
    })
  })
})
