// Invitations and access (V2.32.0), shared by the app (browser) and the
// people edge function (Deno). Only imports the other shared file, so both
// runtimes can use it and it can be tested without a server.
import { normaliseRecoveryCode } from './recovery.ts'

const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'
const LENGTH = 12

/** An invitation code: 12 random symbols (60 bits), shown as XXXX-XXXX-XXXX. */
export function newInviteCode(random: (n: number) => Uint8Array = (n) => crypto.getRandomValues(new Uint8Array(n))): string {
  const s = [...random(LENGTH)].map((b) => ALPHABET[b & 31]).join('')
  return `${s.slice(0, 4)}-${s.slice(4, 8)}-${s.slice(8)}`
}

/** Lower case, spaces and look-alikes are forgiven, as for a recovery code. */
export const normaliseInviteCode = normaliseRecoveryCode

export function isWellFormedInviteCode(input: string): boolean {
  const n = normaliseInviteCode(input)
  return n.length === LENGTH && [...n].every((c) => ALPHABET.includes(c))
}

export const normaliseEmail = (email: string) => email.trim().toLowerCase()

/** What the database keeps instead of the code. The address is part of it, so a code is no use to anybody else. */
export async function hashInviteCode(email: string, code: string): Promise<string> {
  const data = new TextEncoder().encode(`axolotl:invite:${normaliseEmail(email)}:${normaliseInviteCode(code)}`)
  const digest = await crypto.subtle.digest('SHA-256', data)
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

// ---------------------------------------------------------------- the server's side

export interface Invitation {
  id: string
  kind: 'invite' | 'reset'
  email: string
  lab_id: string | null
  user_id: string | null
  wipe_mfa: boolean
}

export interface PeopleStore {
  /** Spends the code. Null when there is no such open invitation. */
  claim(email: string, hash: string): Promise<Invitation | null>
  /** Gives the code back, because what it was for did not happen. */
  release(id: string): Promise<void>
  /** Makes the account, address confirmed: whoever has the code was given it by an admin. */
  createUser(email: string, password: string): Promise<string>
  joinLab(userId: string, labId: string): Promise<void>
  setPassword(userId: string, password: string): Promise<void>
  removeAuthenticators(userId: string): Promise<void>
  /** Asks the database as the caller, which checks that they are an admin with their second factor. */
  setActiveAsCaller(userId: string, on: boolean): Promise<void>
  /** Stops or allows signing in. */
  setBanned(userId: string, banned: boolean): Promise<void>
}

export type PeopleResult = { ok: true; kind?: 'invite' | 'reset' } | { ok: false; error: 'malformed' | 'weak_password' | 'invalid' | 'refused' | 'failed' }

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** The same rule as the app's own (authFlow.ts), checked where it cannot be skipped. */
const goodPassword = (p: string) => p.length >= 12 && p.length <= 72 && /[a-zA-Z]/.test(p) && /[0-9]/.test(p)

export async function handlePeople(store: PeopleStore, body: Record<string, unknown>): Promise<PeopleResult> {
  if (body.action === 'accept') {
    const email = normaliseEmail(String(body.email ?? ''))
    const code = String(body.code ?? '')
    const password = String(body.password ?? '')
    if (!/^\S+@\S+\.\S+$/.test(email) || !isWellFormedInviteCode(code)) return { ok: false, error: 'malformed' }
    if (!goodPassword(password)) return { ok: false, error: 'weak_password' }
    const inv = await store.claim(email, await hashInviteCode(email, code))
    if (!inv) return { ok: false, error: 'invalid' }
    try {
      if (inv.kind === 'reset') {
        if (!inv.user_id) return { ok: false, error: 'invalid' }
        await store.setPassword(inv.user_id, password)
        if (inv.wipe_mfa) await store.removeAuthenticators(inv.user_id)
        return { ok: true, kind: 'reset' }
      }
      const user = await store.createUser(inv.email, password)
      // The account exists now, so the code stays spent even if this fails;
      // an admin sees somebody without a lab and can put them in it.
      if (inv.lab_id) await store.joinLab(user, inv.lab_id).catch(() => undefined)
      return { ok: true, kind: 'invite' }
    } catch {
      await store.release(inv.id).catch(() => undefined)
      return { ok: false, error: 'failed' }
    }
  }

  if (body.action === 'deactivate' || body.action === 'reactivate') {
    const user = String(body.user ?? '')
    if (!UUID.test(user)) return { ok: false, error: 'malformed' }
    const on = body.action === 'reactivate'
    try {
      await store.setActiveAsCaller(user, on)
    } catch {
      return { ok: false, error: 'refused' }
    }
    try {
      await store.setBanned(user, !on)
    } catch {
      return { ok: false, error: 'failed' }
    }
    return { ok: true }
  }
  return { ok: false, error: 'malformed' }
}
