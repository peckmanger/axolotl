// Recovery codes, shared by the app (browser) and the redeem-recovery-code
// edge function (Deno). No imports, so both runtimes can use it.

// Crockford base32: no I, L, O or U, so codes survive being read aloud or handwritten.
const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'
export const RECOVERY_CODE_COUNT = 10

/** One code: 10 random symbols (50 bits), shown as XXXXX-XXXXX. */
export function generateRecoveryCode(random: (n: number) => Uint8Array = defaultRandom): string {
  const bytes = random(10)
  let s = ''
  for (const b of bytes) s += ALPHABET[b & 31]
  return `${s.slice(0, 5)}-${s.slice(5)}`
}

export function generateRecoveryCodes(count = RECOVERY_CODE_COUNT, random?: (n: number) => Uint8Array): string[] {
  const codes = new Set<string>()
  while (codes.size < count) codes.add(generateRecoveryCode(random))
  return [...codes]
}

/** Accepts lower case, spaces, dashes and the usual look-alikes (O→0, I/L→1). */
export function normaliseRecoveryCode(input: string): string {
  return input
    .toUpperCase()
    .replace(/[^0-9A-Z]/g, '')
    .replace(/O/g, '0')
    .replace(/[IL]/g, '1')
}

export function isWellFormedRecoveryCode(input: string): boolean {
  const n = normaliseRecoveryCode(input)
  return n.length === 10 && [...n].every((c) => ALPHABET.includes(c))
}

export async function hashRecoveryCode(input: string): Promise<string> {
  const data = new TextEncoder().encode(`lab-companion:recovery:${normaliseRecoveryCode(input)}`)
  const digest = await crypto.subtle.digest('SHA-256', data)
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

function defaultRandom(n: number): Uint8Array {
  return crypto.getRandomValues(new Uint8Array(n))
}

// ------------------------------------------------------------ redemption

export interface RecoveryStore {
  /** Marks an unused code as used. Returns false if no unused code matched. */
  consume(userId: string, codeHash: string): Promise<boolean>
  remaining(userId: string): Promise<number>
  listTotpFactorIds(userId: string): Promise<string[]>
  deleteFactor(userId: string, factorId: string): Promise<void>
}

export type RedeemResult =
  | { ok: true; removedFactors: number; remainingCodes: number }
  | { ok: false; error: 'malformed' | 'invalid' }

/**
 * Spends one recovery code and removes the user's TOTP factors so they can
 * sign in with their password and enrol a new authenticator.
 */
export async function redeemRecoveryCode(store: RecoveryStore, userId: string, code: string): Promise<RedeemResult> {
  if (!isWellFormedRecoveryCode(code)) return { ok: false, error: 'malformed' }
  const hash = await hashRecoveryCode(code)
  if (!(await store.consume(userId, hash))) return { ok: false, error: 'invalid' }
  const factors = await store.listTotpFactorIds(userId)
  for (const id of factors) await store.deleteFactor(userId, id)
  return { ok: true, removedFactors: factors.length, remainingCodes: await store.remaining(userId) }
}
