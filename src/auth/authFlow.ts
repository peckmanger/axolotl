import {
  generateRecoveryCodes,
  hashRecoveryCode,
} from '../../supabase/functions/_shared/recovery'
import { isWellFormedInviteCode, normaliseEmail } from '../../supabase/functions/_shared/people'
import { forgetSignIn } from '../lib/authMemory'
import { AuthError, type AuthBackend, type AuthSession, type TotpEnrolment } from './backend'

// The app requires two-factor sign-in. Every session walks this state machine:
//
//   signed_out ──password──▶ enrol_mfa ──first code──▶ ready (aal2)
//                   │                                      ▲
//                   └──────▶ challenge_mfa ──code──────────┘
//
// A password reset link signs in at aal1 too. After the authenticator code
// the state is set_password until a new password is chosen (V2.6.1).
//
// A signed-in user without a verified TOTP factor must enrol one before
// anything else. A user with one must enter a code (or spend a recovery
// code, which removes the lost factor and sends them back to enrolment).

export type AuthState =
  | { status: 'signed_out' }
  | { status: 'enrol_mfa'; session: AuthSession }
  | { status: 'challenge_mfa'; session: AuthSession; factorId: string }
  | { status: 'set_password'; session: AuthSession }
  | { status: 'ready'; session: AuthSession }

export const MIN_PASSWORD_LENGTH = 12

const RESET_KEY = 'axolotl:reset-link'
const tabStore = () => {
  try {
    return typeof sessionStorage === 'undefined' ? null : sessionStorage
  } catch {
    return null
  }
}

export function passwordProblem(password: string): string | null {
  if (password.length < MIN_PASSWORD_LENGTH) return `Use at least ${MIN_PASSWORD_LENGTH} characters.`
  if (!/[a-zA-Z]/.test(password) || !/[0-9]/.test(password)) return 'Use letters and at least one number.'
  return null
}

export function normaliseTotpCode(input: string): string {
  return input.replace(/\D/g, '')
}

export class AuthFlow {
  constructor(private backend: AuthBackend) {}

  /** What happened to a password reset, for the app to say once. */
  private passwordNotice: { ok: boolean; text: string } | null = null
  /** Why a reset link did not work, for the sign-in screen to say once. */
  private linkProblem: string | null = null

  /**
   * Opened from a reset link and no new password chosen yet. Kept for the
   * tab, so a reload during the authenticator step does not lose it.
   */
  private get resetting() {
    return tabStore()?.getItem(RESET_KEY) === '1'
  }
  private set resetting(on: boolean) {
    if (on) tabStore()?.setItem(RESET_KEY, '1')
    else tabStore()?.removeItem(RESET_KEY)
  }

  async state(): Promise<AuthState> {
    const link = this.backend.takeResetLink()
    if (link?.ok) this.resetting = true
    else if (link) this.linkProblem = link.message
    const session = await this.backend.getSession()
    if (!session) return { status: 'signed_out' }
    const verified = (await this.backend.listTotpFactors()).filter((f) => f.status === 'verified')
    if (verified.length === 0) return { status: 'enrol_mfa', session }
    if (session.aal !== 'aal2') return { status: 'challenge_mfa', session, factorId: verified[0].id }
    if (this.resetting) return { status: 'set_password', session }
    return { status: 'ready', session }
  }

  /** The result of a password reset, once. */
  takePasswordNotice() {
    const n = this.passwordNotice
    this.passwordNotice = null
    return n
  }

  /** Why the reset link did not work, once. */
  takeLinkProblem() {
    const p = this.linkProblem
    this.linkProblem = null
    return p
  }

  /** Forgot password: a link to the address (the same answer whether or not it has an account). */
  async requestPasswordReset(email: string) {
    const e = email.trim().toLowerCase()
    if (!/^\S+@\S+\.\S+$/.test(e)) throw new AuthError('unknown', 'Enter the email address you sign in with.')
    await this.backend.sendPasswordResetLink(e)
  }

  /** After the reset link and the authenticator code: the new password. */
  async setNewPassword(password: string): Promise<AuthState> {
    const problem = passwordProblem(password)
    if (problem) throw new AuthError('weak_password', problem)
    await this.backend.updatePassword(password)
    this.resetting = false
    this.passwordNotice = { ok: true, text: 'Your new password is set. Use it next time you sign in.' }
    return this.state()
  }

  /** Keeps the old password and goes on into the app. */
  async keepOldPassword(): Promise<AuthState> {
    this.resetting = false
    return this.state()
  }

  /** Signed in: a code to confirm a password change. */
  async requestPasswordChangeCode() {
    await this.backend.sendReauthenticationCode()
  }

  async changePassword(code: string, password: string) {
    const problem = passwordProblem(password)
    if (problem) throw new AuthError('weak_password', problem)
    const digits = normaliseTotpCode(code)
    if (digits.length < 6) throw new AuthError('invalid_code', 'Enter the code from the email.')
    await this.backend.updatePassword(password, digits)
  }

  async signUp(email: string, password: string) {
    const problem = passwordProblem(password)
    if (problem) throw new AuthError('weak_password', problem)
    return this.backend.signUp(email.trim().toLowerCase(), password)
  }

  /** A code from an admin: makes the account or resets it, then signs in. */
  async acceptCode(email: string, code: string, password: string): Promise<AuthState> {
    const problem = passwordProblem(password)
    if (problem) throw new AuthError('weak_password', problem)
    if (!isWellFormedInviteCode(code)) throw new AuthError('invalid_code', 'The code has 12 letters and numbers, like K7QM-4XWD-9TRA.')
    if (!this.backend.acceptCode) throw new AuthError('unknown', 'There are no invitations here.')
    await this.backend.acceptCode(normaliseEmail(email), code, password)
    return this.signIn(email, password)
  }

  async signIn(email: string, password: string): Promise<AuthState> {
    await this.backend.signIn(email.trim().toLowerCase(), password)
    return this.state()
  }

  async signOut() {
    forgetSignIn()
    this.resetting = false
    await this.backend.signOut()
  }

  /** Starts a fresh enrolment, clearing any half-finished one first. */
  async startEnrolment(friendlyName = 'Authenticator'): Promise<TotpEnrolment> {
    for (const f of await this.backend.listTotpFactors()) {
      if (f.status === 'unverified') await this.backend.unenrollFactor(f.id)
    }
    return this.backend.enrollTotp(friendlyName)
  }

  /**
   * Confirms the first code from the authenticator. Returns the one-time
   * recovery codes, which are shown once and only their hashes are stored.
   */
  async finishEnrolment(factorId: string, code: string): Promise<string[]> {
    await this.verify(factorId, code)
    return this.regenerateRecoveryCodes()
  }

  async verify(factorId: string, code: string): Promise<AuthState> {
    const digits = normaliseTotpCode(code)
    if (digits.length !== 6) throw new AuthError('invalid_code', 'Enter the 6-digit code.')
    await this.backend.verifyTotp(factorId, digits)
    return this.state()
  }

  async regenerateRecoveryCodes(): Promise<string[]> {
    const codes = generateRecoveryCodes()
    await this.backend.replaceRecoveryCodes(await Promise.all(codes.map(hashRecoveryCode)))
    return codes
  }

  async useRecoveryCode(code: string): Promise<AuthState> {
    await this.backend.redeemRecoveryCode(code)
    return this.state()
  }
}
