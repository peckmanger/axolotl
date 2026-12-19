import type { SupabaseClient } from '@supabase/supabase-js'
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

export function createSupabaseAuthBackend(supabase: SupabaseClient): AuthBackend {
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

    async sendPasswordResetCode(email) {
      // The "Reset password" email template must show {{ .Token }} for the code to arrive (SETUP.md).
      await unwrap(supabase.auth.resetPasswordForEmail(email))
    },

    async verifyPasswordResetCode(email, code) {
      await unwrap(supabase.auth.verifyOtp({ email, token: code, type: 'recovery' }))
    },

    async sendReauthenticationCode() {
      await unwrap(supabase.auth.reauthenticate())
    },

    async updatePassword(password, code) {
      await unwrap(supabase.auth.updateUser(code ? { password, nonce: code } : { password }))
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
