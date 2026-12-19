import { Secret, TOTP } from 'otpauth'
import { redeemRecoveryCode, type RecoveryStore } from '../../supabase/functions/_shared/recovery'
import { AuthError, type AuthBackend, type AuthSession, type TotpFactor } from './backend'

// An in-memory auth server that behaves like Supabase Auth where it matters:
// real RFC 6238 TOTP checking, aal1 → aal2 upgrade, unverified factors, one-
// time recovery codes. Used by demo mode (no Supabase project needed) and by
// the tests. Passwords are hashed with SHA-256 here only because it is a fake.

interface FakeFactor extends TotpFactor {
  secret: string
  lastUsedStep?: number
}
interface FakeUser {
  id: string
  email: string
  passwordHash: string
  confirmed: boolean
  factors: FakeFactor[]
  recovery: { hash: string; usedAt?: number }[]
  avatar?: { animal: string; colour: string } | null
  /** The last emailed code and what it is for. */
  code?: { value: string; kind: 'recovery' | 'reauth'; at: number }
}

export interface MemoryAuthOptions {
  requireEmailConfirmation?: boolean
  now?: () => number
  /** Persist users and the session, e.g. to localStorage in demo mode. */
  storage?: { load(): string | null; save(value: string): void }
}

const sha = async (s: string) =>
  [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))]
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')

export class MemoryAuthBackend implements AuthBackend {
  users = new Map<string, FakeUser>()
  session: { userId: string; aal: 'aal1' | 'aal2' } | null = null
  failedAttempts = 0
  /** The last email "sent", for the demo to show and the tests to read. */
  inbox: string | null = null
  private listeners = new Set<() => void>()
  private now: () => number

  constructor(private opts: MemoryAuthOptions = {}) {
    this.now = opts.now ?? Date.now
    const saved = opts.storage?.load()
    if (saved) {
      const parsed = JSON.parse(saved) as { users: FakeUser[]; session: MemoryAuthBackend['session'] }
      this.users = new Map(parsed.users.map((u) => [u.email, u]))
      this.session = parsed.session
    }
  }

  private persist() {
    this.opts.storage?.save(JSON.stringify({ users: [...this.users.values()], session: this.session }))
    this.listeners.forEach((l) => l())
  }

  private me(): FakeUser {
    const u = this.session && [...this.users.values()].find((x) => x.id === this.session!.userId)
    if (!u) throw new AuthError('not_signed_in')
    return u
  }

  /** Test helper: the current code an authenticator app would show. */
  codeFor(factorId: string, at = this.now()): string {
    const f = [...this.users.values()].flatMap((u) => u.factors).find((x) => x.id === factorId)
    if (!f) throw new Error('no such factor')
    return new TOTP({ secret: Secret.fromBase32(f.secret) }).generate({ timestamp: at })
  }

  confirmEmail(email: string) {
    const u = this.users.get(email)
    if (u) u.confirmed = true
    this.persist()
  }

  async signUp(email: string, password: string) {
    if (this.users.has(email)) throw new AuthError('user_exists', 'An account with this email already exists.')
    const user: FakeUser = {
      id: crypto.randomUUID(),
      email,
      passwordHash: await sha(password),
      confirmed: !this.opts.requireEmailConfirmation,
      factors: [],
      recovery: [],
    }
    this.users.set(email, user)
    if (user.confirmed) this.session = { userId: user.id, aal: 'aal1' }
    this.persist()
    return { needsEmailConfirmation: !user.confirmed }
  }

  async signIn(email: string, password: string) {
    const u = this.users.get(email)
    if (!u || u.passwordHash !== (await sha(password))) {
      throw new AuthError('invalid_credentials', 'Email or password is wrong.')
    }
    if (!u.confirmed) throw new AuthError('email_not_confirmed', 'Confirm your email first.')
    this.session = { userId: u.id, aal: 'aal1' }
    this.persist()
  }

  async signOut() {
    this.session = null
    this.persist()
  }

  async getSession(): Promise<AuthSession | null> {
    if (!this.session) return null
    const u = this.me()
    return { userId: u.id, email: u.email, aal: this.session.aal, avatar: u.avatar ?? null }
  }

  private mail(u: FakeUser, kind: 'recovery' | 'reauth') {
    const value = String(Math.floor(100000 + Math.random() * 900000))
    u.code = { value, kind, at: this.now() }
    this.inbox = kind === 'recovery' ? 'Reset Password. Follow this link to reset the password for your user.' : `Confirm reauthentication. Enter the code: ${value}`
    if (kind === 'recovery') this.resetFor = u.email
  }

  /** Who the last reset email went to, so the demo can "open" its link. */
  private resetFor: string | null = null
  /** Set when a reset link was opened, until the app asks. */
  private openedLink: { ok: true } | { ok: false; message: string } | null = null

  private spend(u: FakeUser, kind: 'recovery' | 'reauth', code: string) {
    const ok = u.code && u.code.kind === kind && u.code.value === code.trim() && this.now() - u.code.at < 3600_000
    if (!ok) throw new AuthError('invalid_code', 'That code is not right, or it has expired. Ask for a new one.')
    u.code = undefined
  }

  async sendPasswordResetLink(email: string) {
    const u = this.users.get(email)
    // Like Supabase: the same answer whether or not the address has an account.
    if (u) this.mail(u, 'recovery')
    this.persist()
  }

  /** Opens the link in the last reset email: like Supabase, it signs in at aal1, once, within the hour. */
  async demoOpenResetLink() {
    const u = this.resetFor ? this.users.get(this.resetFor) : undefined
    const fresh = u?.code && u.code.kind === 'recovery' && this.now() - u.code.at < 3600_000
    if (!u || !fresh) {
      this.openedLink = { ok: false, message: 'That reset link was used already or has expired. Ask for a new one.' }
    } else {
      u.code = undefined
      this.session = { userId: u.id, aal: 'aal1' }
      this.openedLink = { ok: true }
    }
    this.persist()
  }

  takeResetLink() {
    const l = this.openedLink
    this.openedLink = null
    return l
  }

  async sendReauthenticationCode() {
    this.mail(this.me(), 'reauth')
    this.persist()
  }

  async updatePassword(password: string, code?: string) {
    const u = this.me()
    if (u.factors.some((f) => f.status === 'verified') && this.session!.aal !== 'aal2') throw new AuthError('not_signed_in', 'Verify your authenticator first.')
    if (code !== undefined) this.spend(u, 'reauth', code)
    const hash = await sha(password)
    if (hash === u.passwordHash) throw new AuthError('weak_password', 'Choose a password you have not used here before.')
    u.passwordHash = hash
    this.persist()
  }

  async setAvatar(avatar: { animal: string; colour: string }) {
    this.me().avatar = avatar
    this.persist()
  }

  demoInbox() {
    return this.inbox
  }

  async listTotpFactors(): Promise<TotpFactor[]> {
    return this.me().factors.map(({ id, friendlyName, status }) => ({ id, friendlyName, status }))
  }

  async enrollTotp(friendlyName: string) {
    const u = this.me()
    // Like Supabase: adding a second factor needs an aal2 session.
    if (u.factors.some((f) => f.status === 'verified') && this.session!.aal !== 'aal2') {
      throw new AuthError('not_signed_in', 'Verify your existing factor first.')
    }
    const secret = new Secret({ size: 20 })
    const totp = new TOTP({ issuer: 'Axolotl', label: u.email, secret })
    const factor: FakeFactor = { id: crypto.randomUUID(), friendlyName, status: 'unverified', secret: secret.base32 }
    u.factors.push(factor)
    this.persist()
    return { factorId: factor.id, uri: totp.toString(), secret: secret.base32 }
  }

  async verifyTotp(factorId: string, code: string) {
    const u = this.me()
    const f = u.factors.find((x) => x.id === factorId)
    if (!f) throw new AuthError('invalid_code', 'Unknown authenticator.')
    if (this.failedAttempts >= 5) throw new AuthError('rate_limited', 'Too many attempts. Wait a minute.')
    const totp = new TOTP({ secret: Secret.fromBase32(f.secret) })
    const delta = totp.validate({ token: code, timestamp: this.now(), window: 1 })
    const step = Math.floor(this.now() / 30000) + (delta ?? 0)
    if (delta === null || (f.lastUsedStep !== undefined && step <= f.lastUsedStep)) {
      this.failedAttempts++
      throw new AuthError('invalid_code', 'That code is not right. Check the time on your phone and try the next one.')
    }
    this.failedAttempts = 0
    f.lastUsedStep = step
    f.status = 'verified'
    this.session!.aal = 'aal2'
    this.persist()
  }

  async unenrollFactor(factorId: string) {
    const u = this.me()
    const f = u.factors.find((x) => x.id === factorId)
    if (f?.status === 'verified' && this.session!.aal !== 'aal2') throw new AuthError('not_signed_in')
    u.factors = u.factors.filter((x) => x.id !== factorId)
    this.persist()
  }

  async replaceRecoveryCodes(hashes: string[]) {
    if (this.session?.aal !== 'aal2') throw new AuthError('not_signed_in', 'Needs a verified session.')
    this.me().recovery = hashes.map((hash) => ({ hash }))
    this.persist()
  }

  async redeemRecoveryCode(code: string) {
    const u = this.me()
    const store: RecoveryStore = {
      consume: async (_id, hash) => {
        const r = u.recovery.find((x) => x.hash === hash && !x.usedAt)
        if (!r) return false
        r.usedAt = this.now()
        return true
      },
      remaining: async () => u.recovery.filter((x) => !x.usedAt).length,
      listTotpFactorIds: async () => u.factors.map((f) => f.id),
      deleteFactor: async (_id, factorId) => {
        u.factors = u.factors.filter((f) => f.id !== factorId)
      },
    }
    const res = await redeemRecoveryCode(store, u.id, code)
    if (!res.ok) throw new AuthError('invalid_recovery_code', 'That recovery code is not valid or was already used.')
    this.persist()
  }

  async remainingRecoveryCodes() {
    return this.me().recovery.filter((x) => !x.usedAt).length
  }

  onChange(listener: () => void) {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }
}

