import type { SupabaseClient } from '@supabase/supabase-js'
import type { PeopleResult } from '../../supabase/functions/_shared/people'
import { AuthError, type AuthBackend, type AuthErrorCode, type TotpFactor } from './backend'

function mapError(e: unknown): AuthError {
  if (e instanceof AuthError) return e
  const err = e as { code?: string; status?: number; message?: string; name?: string }
  const msg = err?.message ?? String(e)
  const byCode: Record<string, AuthErrorCode> = {
    invalid_credentials: 'invalid_credentials',
    email_not_confirmed: 'email_not_confirmed',
    weak_password: 'weak_password',
    user_already_exists: 'user_exists',
    email_exists: 'user_exists',
    mfa_verification_failed: 'invalid_code',
    otp_expired: 'invalid_code',
    reauthentication_not_valid: 'invalid_code',
    same_password: 'weak_password',
    mfa_challenge_expired: 'invalid_code',
    over_request_rate_limit: 'rate_limited',
    over_email_send_rate_limit: 'rate_limited',
    signup_disabled: 'signup_disabled',
  }
  if (/Invalid path specified in request URL/i.test(msg)) {
    return new AuthError('unknown', 'The Supabase address in .env.local is wrong. It must be exactly https://<project id>.supabase.co with nothing after it.')
  }
  if (/signups not allowed/i.test(msg)) return new AuthError('signup_disabled', msg)
  if (err?.code && byCode[err.code]) return new AuthError(byCode[err.code], msg)
  if (err?.name === 'AuthRetryableFetchError' || /fetch|network/i.test(msg)) return new AuthError('network', msg)
  if (err?.status === 429) return new AuthError('rate_limited', msg)
  return new AuthError('unknown', msg)
}

// Supabase calls resolve to { data, error } unions; this throws on error and returns data.
type Ok<R> = NonNullable<Extract<R, { error: null }> extends { data: infer D } ? D : never>
async function unwrap<R extends { data: unknown; error: unknown }>(p: PromiseLike<R>): Promise<Ok<R>> {
  let res
  try {
    res = await p
  } catch (e) {
    throw mapError(e)
  }
  if (res.error) throw mapError(res.error)
  return res.data as Ok<R>
}

type ResetLink = ReturnType<AuthBackend['takeResetLink']>

/**
 * Reads a password reset link from the address bar. Call it before the
 * Supabase client starts, because the client clears the address once it has
 * signed in from it. The default email links through Supabase back to the app
 * with `#access_token…&type=recovery`, or `#error=…` when the link is spent.
 */
export function readResetLink(loc: { hash: string; search: string } = window.location): ResetLink {
  const p = new URLSearchParams(loc.hash.replace(/^#/, ''))
  const q = new URLSearchParams(loc.search)
  if (p.get('type') === 'recovery' && p.get('access_token')) return { ok: true }
  const code = p.get('error_code') ?? q.get('error_code')
  if (code) {
    const expired = code === 'otp_expired' || /expired|invalid/i.test(p.get('error_description') ?? q.get('error_description') ?? '')
    return { ok: false, message: expired ? 'That email link was used already or has expired. Ask for a new one.' : `That email link did not work (${code.replace(/_/g, ' ')}). Ask for a new one.` }
  }
  return null
}

export function createSupabaseAuthBackend(supabase: SupabaseClient, resetLink: ResetLink = null): AuthBackend {
  let link = resetLink
  // Backup: the client also announces a reset link when it signs in from one.
  supabase.auth.onAuthStateChange((event) => {
    if (event === 'PASSWORD_RECOVERY' && !link) link = { ok: true }
  })
  return {
    async signUp(email, password) {
      const data = await unwrap(
        supabase.auth.signUp({ email, password, options: { emailRedirectTo: window.location.origin + import.meta.env.BASE_URL } }),
      )
      return { needsEmailConfirmation: !data.session }
    },

    async signIn(email, password) {
      await unwrap(supabase.auth.signInWithPassword({ email, password }))
    },

    async signOut() {
      const { error } = await supabase.auth.signOut()
      if (error) throw mapError(error)
    },

    async getSession() {
      const { session } = await unwrap(supabase.auth.getSession())
      if (!session) return null
      const aal = await unwrap(supabase.auth.mfa.getAuthenticatorAssuranceLevel())
      const meta = (session.user.user_metadata ?? {}) as { avatar?: { animal?: unknown; colour?: unknown } }
      const avatar = meta.avatar && typeof meta.avatar.animal === 'string' && typeof meta.avatar.colour === 'string' ? { animal: meta.avatar.animal, colour: meta.avatar.colour } : null
      return {
        userId: session.user.id,
        email: session.user.email ?? '',
        aal: aal.currentLevel === 'aal2' ? 'aal2' : 'aal1',
        avatar,
      }
    },

    async listTotpFactors() {
      const data = await unwrap(supabase.auth.mfa.listFactors())
      return data.all
        .filter((f) => f.factor_type === 'totp')
        .map<TotpFactor>((f) => ({
          id: f.id,
          friendlyName: f.friendly_name ?? 'Authenticator',
          status: f.status === 'verified' ? 'verified' : 'unverified',
        }))
    },

    async enrollTotp(friendlyName) {
      const data = await unwrap(
        supabase.auth.mfa.enroll({ factorType: 'totp', friendlyName: `${friendlyName} ${new Date().toISOString().slice(0, 16)}` }),
      )
      return { factorId: data.id, uri: data.totp.uri, secret: data.totp.secret, qrCode: data.totp.qr_code }
    },

    async verifyTotp(factorId, code) {
      await unwrap(supabase.auth.mfa.challengeAndVerify({ factorId, code }))
    },

    async unenrollFactor(factorId) {
      await unwrap(supabase.auth.mfa.unenroll({ factorId }))
    },

    async replaceRecoveryCodes(hashes) {
      await unwrap(supabase.rpc('replace_recovery_codes', { code_hashes: hashes }))
    },

    async redeemRecoveryCode(code) {
      const { data, error } = await supabase.functions.invoke('redeem-recovery-code', { body: { code } })
      if (error || !data?.ok) throw new AuthError('invalid_recovery_code', 'That recovery code is not valid or was already used.')
      // Factors are gone server-side; refresh so the session reflects it.
      await unwrap(supabase.auth.refreshSession())
    },

    async remainingRecoveryCodes() {
      const { count, error } = await supabase
        .from('mfa_recovery_codes')
        .select('id', { count: 'exact', head: true })
        .is('used_at', null)
      if (error) throw mapError(error)
      return count ?? 0
    },

    async sendPasswordResetLink(email) {
      // Supabase's default "Reset password" email links back here (SETUP.md Part 21).
      await unwrap(supabase.auth.resetPasswordForEmail(email, { redirectTo: window.location.origin + import.meta.env.BASE_URL }))
    },

    takeResetLink() {
      const l = link
      link = null
      return l
    },

    async sendReauthenticationCode() {
      await unwrap(supabase.auth.reauthenticate())
    },

    async updatePassword(password, code) {
      await unwrap(supabase.auth.updateUser(code ? { password, nonce: code } : { password }))
    },

    async acceptCode(email, code, password) {
      const { data, error } = await supabase.functions.invoke('people', { body: { action: 'accept', email, code, password } })
      if (error) throw new AuthError('network', 'The server could not be reached. Try again in a moment.')
      const r = data as PeopleResult
      if (r.ok) return
      if (r.error === 'weak_password') throw new AuthError('weak_password', 'Use 12 to 72 characters, with letters and at least one number.')
      if (r.error === 'failed') throw new AuthError('unknown', 'The server could not finish this. Your code still works, so try again in a moment.')
      throw new AuthError('invalid_code', 'That code does not work for this address. It may have been used or be out of date. Check the address, or ask for a new code.')
    },

    async setAvatar(avatar) {
      await unwrap(supabase.auth.updateUser({ data: { avatar } }))
    },

    onChange(listener) {
      const { data } = supabase.auth.onAuthStateChange(() => listener())
      return () => data.subscription.unsubscribe()
    },
  }
}
