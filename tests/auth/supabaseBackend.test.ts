import type { SupabaseClient } from '@supabase/supabase-js'
import { createSupabaseAuthBackend } from '../../src/auth/supabaseBackend'

// The Supabase adapter: checks it calls the right supabase-js methods and
// turns their { data, error } results into the app's AuthError codes.

function fakeClient(over: Record<string, unknown> = {}) {
  const calls: [string, unknown][] = []
  const rec =
    (name: string, result: unknown) =>
    async (arg?: unknown) => {
      calls.push([name, arg])
      return typeof result === 'function' ? (result as (a: unknown) => unknown)(arg) : result
    }
  const client = {
    auth: {
      signUp: rec('signUp', over.signUp ?? { data: { session: null, user: {} }, error: null }),
      signInWithPassword: rec('signInWithPassword', over.signInWithPassword ?? { data: { session: {}, user: {} }, error: null }),
      signOut: rec('signOut', { error: null }),
      getSession: rec('getSession', over.getSession ?? { data: { session: { user: { id: 'u1', email: 'p@x.org' } } }, error: null }),
      refreshSession: rec('refreshSession', { data: { session: {} }, error: null }),
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
      mfa: {
        getAuthenticatorAssuranceLevel: rec('aal', over.aal ?? { data: { currentLevel: 'aal1', nextLevel: 'aal2' }, error: null }),
        listFactors: rec('listFactors', {
          data: {
            all: [
              { id: 'f1', factor_type: 'totp', status: 'verified', friendly_name: 'Phone' },
              { id: 'f2', factor_type: 'totp', status: 'unverified' },
              { id: 'f3', factor_type: 'phone', status: 'verified' },
            ],
          },
          error: null,
        }),
        enroll: rec('enroll', { data: { id: 'f9', totp: { uri: 'otpauth://totp/x', secret: 'ABC', qr_code: '<svg/>' } }, error: null }),
        challengeAndVerify: rec('challengeAndVerify', over.challengeAndVerify ?? { data: {}, error: null }),
        unenroll: rec('unenroll', { data: {}, error: null }),
      },
    },
    rpc: async (name: string) => (calls.push(['rpc', name]), { data: 10, error: null }),
    functions: { invoke: rec('invoke', over.invoke ?? { data: { ok: true }, error: null }) },
  }
  return { client: client as unknown as SupabaseClient, calls }
}

describe('Supabase auth adapter', () => {
  it('signUp reports when email confirmation is needed', async () => {
    const { client } = fakeClient()
    expect(await createSupabaseAuthBackend(client).signUp('p@x.org', 'pw')).toEqual({ needsEmailConfirmation: true })
  })

  it('maps Supabase error codes to app error codes', async () => {
    const cases: [string, string][] = [
      ['invalid_credentials', 'invalid_credentials'],
      ['email_not_confirmed', 'email_not_confirmed'],
      ['over_request_rate_limit', 'rate_limited'],
    ]
    for (const [supa, ours] of cases) {
      const { client } = fakeClient({ signInWithPassword: { data: { session: null, user: null }, error: { code: supa, message: supa } } })
      await expect(createSupabaseAuthBackend(client).signIn('p@x.org', 'pw')).rejects.toMatchObject({ code: ours })
    }
    const { client } = fakeClient({ challengeAndVerify: { data: null, error: { code: 'mfa_verification_failed', message: 'bad' } } })
    await expect(createSupabaseAuthBackend(client).verifyTotp('f1', '123456')).rejects.toMatchObject({ code: 'invalid_code' })
  })

  it('treats fetch failures as network errors', async () => {
    const { client } = fakeClient({
      signInWithPassword: () => {
        throw new TypeError('Failed to fetch')
      },
    })
    await expect(createSupabaseAuthBackend(client).signIn('p@x.org', 'pw')).rejects.toMatchObject({ code: 'network' })
  })

  it('reads the assurance level from Supabase', async () => {
    const { client } = fakeClient({ aal: { data: { currentLevel: 'aal2' }, error: null } })
    expect(await createSupabaseAuthBackend(client).getSession()).toEqual({ userId: 'u1', email: 'p@x.org', aal: 'aal2', avatar: null })
    const none = fakeClient({ getSession: { data: { session: null }, error: null } })
    expect(await createSupabaseAuthBackend(none.client).getSession()).toBeNull()
  })

  it('lists only TOTP factors, verified and not', async () => {
    const { client } = fakeClient()
    expect(await createSupabaseAuthBackend(client).listTotpFactors()).toEqual([
      { id: 'f1', friendlyName: 'Phone', status: 'verified' },
      { id: 'f2', friendlyName: 'Authenticator', status: 'unverified' },
    ])
  })

  it('verifies with challengeAndVerify and stores recovery hashes through the RPC', async () => {
    const { client, calls } = fakeClient()
    const b = createSupabaseAuthBackend(client)
    await b.verifyTotp('f1', '123456')
    await b.replaceRecoveryCodes(['a'.repeat(64)])
    expect(calls).toContainEqual(['challengeAndVerify', { factorId: 'f1', code: '123456' }])
    expect(calls).toContainEqual(['rpc', 'replace_recovery_codes'])
  })

  it('redeems a recovery code through the edge function, then refreshes the session', async () => {
    const { client, calls } = fakeClient()
    await createSupabaseAuthBackend(client).redeemRecoveryCode('AAAAA-BBBBB')
    expect(calls.map((c) => c[0])).toEqual(['invoke', 'refreshSession'])
    const bad = fakeClient({ invoke: { data: { ok: false, error: 'invalid' }, error: null } })
    await expect(createSupabaseAuthBackend(bad.client).redeemRecoveryCode('AAAAA-BBBBB')).rejects.toMatchObject({ code: 'invalid_recovery_code' })
  })
})
