// Makes the pair of keys that lets your Supabase project send notifications
// to your devices (the "VAPID" keys of the Web Push standard).
//
//   node scripts/vapid.mjs
//
// Axolotl does the same thing in the app, with no Terminal: Settings →
// Notifications → Setting up the server → Make the keys. SETUP.md, Part 15.1
// is written around that. This script is here for a machine without the app,
// and for the tests of the key format.
//
// It prints two lines. Both go into Supabase's secrets, and nowhere else:
// the app asks the server for the public one. SETUP.md, Part 15 says where.
//
// Run it once. Changing the keys later stops every device receiving
// notifications until each turns them on again.
//
// The same five lines of WebCrypto are in
// supabase/functions/_shared/webpush.ts (generateVapidKeys); they are
// repeated here so this script runs with nothing installed and nothing
// compiled.

const b64url = (bytes) => Buffer.from(bytes).toString('base64url')

const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify'])
const publicKey = b64url(new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey)))
const { d: privateKey } = await crypto.subtle.exportKey('jwk', pair.privateKey)

console.log(`
Paste both into Supabase (SETUP.md, Part 15.2), then close this window.

VAPID_PUBLIC_KEY=${publicKey}
VAPID_PRIVATE_KEY=${privateKey}
`)
