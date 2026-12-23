// Signing an experiment.
//
// Once an experiment is signed it is the record of what was done, and it is
// never edited quietly again. The write-up, the details, the set-up and the
// calculations stay exactly as they were signed. What can still happen is a
// correction: a note appended underneath with when, who and why. The
// original stays in place, so anyone reading it sees what was signed and
// every correction since, in order.
//
// The same rule is enforced three times: here (the app refuses the save),
// in the folder import (an edited file is put back, the edit kept beside it)
// and in Postgres (a trigger refuses the update).

export interface Correction {
  id: string
  /** When it was added, ISO time. */
  at: string
  /** Who added it: the signed-in account. */
  author: string
  /** Why the signed record needed correcting. Required. */
  reason: string
  /** The correction itself. */
  text: string
}

/** Somebody else who read the signed record and signed it too (V2.35.0). Only the server adds one. */
export interface Witness {
  id: string
  name: string
  at: string
}

export interface Signature {
  signed_at?: string | null
  signed_by?: string | null
  corrections?: Correction[]
  witnesses?: Witness[]
}

export class SignedRecordError extends Error {
  constructor(message = 'This experiment is signed. Add a correction instead: the original stays as it was signed.') {
    super(message)
    this.name = 'SignedRecordError'
  }
}

const str = (v: unknown) => (v == null ? '' : String(v))

export function toCorrections(raw: unknown): Correction[] {
  if (!Array.isArray(raw)) return []
  return raw
    .filter((c): c is Record<string, unknown> => !!c && typeof c === 'object')
    .map((c) => ({ id: str(c.id), at: str(c.at), author: str(c.author), reason: str(c.reason), text: str(c.text) }))
    .filter((c) => c.id && c.at)
}

function toWitnesses(raw: unknown): Witness[] {
  if (!Array.isArray(raw)) return []
  return raw.filter((w): w is Record<string, unknown> => !!w && typeof w === 'object').map((w) => ({ id: str(w.id), name: str(w.name), at: str(w.at) }))
}

export function toSignature(d: Record<string, unknown>): Required<Signature> {
  return {
    signed_at: d.signed_at ? String(d.signed_at) : null,
    signed_by: d.signed_by ? String(d.signed_by) : null,
    corrections: toCorrections(d.corrections),
    witnesses: toWitnesses(d.witnesses),
  }
}

export const isSigned = (x: { signed_at?: string | null }) => !!x.signed_at

/** Signs: from now on the record is fixed. */
export function sign<T extends Signature>(x: T, author: string, now = new Date()): T {
  if (isSigned(x)) throw new SignedRecordError('This experiment is already signed.')
  if (!author.trim()) throw new Error('Signing needs to know who you are. Sign in again and retry.')
  return { ...x, signed_at: now.toISOString(), signed_by: author.trim(), corrections: [] }
}

/** Appends a correction to a signed record. Nothing else changes. */
export function addCorrection<T extends Signature>(x: T, c: { author: string; reason: string; text: string }, now = new Date()): T {
  if (!isSigned(x)) throw new Error('Only a signed experiment takes corrections. Until then, edit it directly.')
  const reason = c.reason.trim()
  const text = c.text.trim()
  if (!reason) throw new Error('Say why the correction is needed.')
  if (!text) throw new Error('Write the correction.')
  if (!c.author.trim()) throw new Error('A correction needs to know who you are. Sign in again and retry.')
  const correction: Correction = { id: crypto.randomUUID(), at: now.toISOString(), author: c.author.trim(), reason, text }
  return { ...x, corrections: [...(x.corrections ?? []), correction] }
}

/** Key order must not matter when comparing, nor a field that is missing rather than null. */
function canon(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canon).join(',')}]`
  if (v && typeof v === 'object') {
    const o = v as Record<string, unknown>
    return `{${Object.keys(o)
      .filter((k) => o[k] !== undefined && o[k] !== null) // missing and null mean the same
      .sort()
      .map((k) => `${JSON.stringify(k)}:${canon(o[k])}`)
      .join(',')}}`
  }
  return JSON.stringify(v ?? null)
}

const SERVER = ['owner', 'created_at', 'updated_at', 'witnesses']

/**
 * Why `next` may not replace `current`, or null when it may. A signed record
 * may only gain corrections at the end; the signature itself, every other
 * field and every earlier correction stay as they are.
 */
export function signedChangeRefusal(current: Record<string, unknown> | null | undefined, next: Record<string, unknown>): string | null {
  if (!current || !current.signed_at) return null
  const rest = (r: Record<string, unknown>) => {
    const out: Record<string, unknown> = {}
    for (const [k, v] of Object.entries(r)) if (k !== 'corrections' && !SERVER.includes(k)) out[k] = v ?? null
    return out
  }
  if (canon(rest(current)) !== canon(rest(next))) return 'This experiment is signed and cannot be changed. Add a correction instead.'
  const before = toCorrections(current.corrections)
  const after = Array.isArray(next.corrections) ? (next.corrections as unknown[]) : []
  if (after.length < before.length || canon(after.slice(0, before.length)) !== canon(before)) {
    return 'Corrections to a signed experiment can only be added, never changed or removed.'
  }
  const added = toCorrections(after.slice(before.length))
  if (added.length !== after.length - before.length || added.some((c) => !c.reason.trim() || !c.text.trim() || !c.author.trim())) {
    return 'A correction needs a time, an author, a reason and the text.'
  }
  return null
}
