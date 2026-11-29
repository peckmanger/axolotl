import { AuthError } from '../../src/auth/backend'
import { AuthFlow } from '../../src/auth/authFlow'
import { MemoryAuthBackend } from '../../src/auth/memoryBackend'

// Password + TOTP, end to end against the in-memory auth server, which checks
// codes with real RFC 6238 maths. The clock is controlled so tests can step
// through 30-second TOTP windows.

const EMAIL = 'paul@example.org'
const PASSWORD = 'correct horse 42 battery'

function setup(opts: { requireEmailConfirmation?: boolean } = {}) {
  let now = Date.parse('2026-11-29T09:00:00Z')
  const backend = new MemoryAuthBackend({ ...opts, now: () => now })
  const flow = new AuthFlow(backend)
  return {
    backend,
    flow,
    advance(seconds: number) {
      now += seconds * 1000
    },
  }
}

async function enrolled() {
  const t = setup()
  await t.flow.signUp(EMAIL, PASSWORD)
  const enrolment = await t.flow.startEnrolment()
  const codes = await t.flow.finishEnrolment(enrolment.factorId, t.backend.codeFor(enrolment.factorId))
  await t.flow.signOut()
  return { ...t, factorId: enrolment.factorId, codes }
}

const code = (e: unknown) => (e as AuthError).code

describe('password', () => {
  it('rejects weak passwords before contacting the server', async () => {
    const { flow, backend } = setup()
    await expect(flow.signUp(EMAIL, 'short1')).rejects.toMatchObject({ code: 'weak_password' })
    await expect(flow.signUp(EMAIL, 'onlylettersnonumbers')).rejects.toMatchObject({ code: 'weak_password' })
    expect(backend.users.size).toBe(0)
  })

  it('signing up starts a session that must enrol TOTP before anything else', async () => {
    const { flow } = setup()
    await flow.signUp(EMAIL, PASSWORD)
    expect((await flow.state()).status).toBe('enrol_mfa')
  })

  it('normalises the email', async () => {
    const { flow } = setup()
    await flow.signUp('  Paul@Example.ORG ', PASSWORD)
    await flow.signOut()
    expect((await flow.signIn('paul@example.org', PASSWORD)).status).toBe('enrol_mfa')
  })

  it('refuses a second account with the same email', async () => {
    const { flow } = setup()
    await flow.signUp(EMAIL, PASSWORD)
    await expect(flow.signUp(EMAIL, PASSWORD)).rejects.toMatchObject({ code: 'user_exists' })
  })

  it('wrong password and unknown email give the same error', async () => {
    const { flow } = await enrolled()
    const a = await flow.signIn(EMAIL, 'wrong password 1').catch(code)
    const b = await flow.signIn('nobody@example.org', PASSWORD).catch(code)
    expect(a).toBe('invalid_credentials')
    expect(b).toBe('invalid_credentials')
    expect((await flow.state()).status).toBe('signed_out')
  })

  it('with email confirmation on, sign-in waits for the confirmation', async () => {
    const { flow, backend } = setup({ requireEmailConfirmation: true })
    expect(await flow.signUp(EMAIL, PASSWORD)).toEqual({ needsEmailConfirmation: true })
    expect((await flow.state()).status).toBe('signed_out')
    await expect(flow.signIn(EMAIL, PASSWORD)).rejects.toMatchObject({ code: 'email_not_confirmed' })
    backend.confirmEmail(EMAIL)
    expect((await flow.signIn(EMAIL, PASSWORD)).status).toBe('enrol_mfa')
  })
})

describe('TOTP enrolment', () => {
  it('a wrong first code leaves the factor unverified', async () => {
    const { flow } = setup()
    await flow.signUp(EMAIL, PASSWORD)
    const e = await flow.startEnrolment()
    expect(e.uri).toMatch(/^otpauth:\/\/totp\/Axolotl:paul%40example\.org\?/)
    expect(e.secret).toMatch(/^[A-Z2-7]{32}$/)
    await expect(flow.finishEnrolment(e.factorId, '000000')).rejects.toMatchObject({ code: 'invalid_code' })
    expect((await flow.state()).status).toBe('enrol_mfa')
  })

  it('rejects codes that are not 6 digits without a server round trip', async () => {
    const { flow } = setup()
    await flow.signUp(EMAIL, PASSWORD)
    const e = await flow.startEnrolment()
    await expect(flow.verify(e.factorId, '12345')).rejects.toMatchObject({ code: 'invalid_code' })
  })

  it('the right code turns two-factor on, upgrades to aal2 and returns 10 recovery codes', async () => {
    const { flow, backend } = setup()
    await flow.signUp(EMAIL, PASSWORD)
    const e = await flow.startEnrolment()
    const codes = await flow.finishEnrolment(e.factorId, backend.codeFor(e.factorId))
    expect(codes).toHaveLength(10)
    const state = await flow.state()
    expect(state.status).toBe('ready')
    expect(state.status === 'ready' && state.session.aal).toBe('aal2')
    expect(await backend.remainingRecoveryCodes()).toBe(10)
  })

  it('accepts a code typed with a space ("123 456")', async () => {
    const { flow, backend } = setup()
    await flow.signUp(EMAIL, PASSWORD)
    const e = await flow.startEnrolment()
    const c = backend.codeFor(e.factorId)
    await flow.finishEnrolment(e.factorId, `${c.slice(0, 3)} ${c.slice(3)}`)
    expect((await flow.state()).status).toBe('ready')
  })

  it('restarting enrolment clears the half-finished factor', async () => {
    const { flow, backend } = setup()
    await flow.signUp(EMAIL, PASSWORD)
    await flow.startEnrolment()
    await flow.startEnrolment()
    const factors = await backend.listTotpFactors()
    expect(factors).toHaveLength(1)
    expect(factors[0].status).toBe('unverified')
  })
})

describe('TOTP sign-in challenge', () => {
  it('password alone is not enough once TOTP is on', async () => {
    const { flow } = await enrolled()
    const state = await flow.signIn(EMAIL, PASSWORD)
    expect(state.status).toBe('challenge_mfa')
  })

  it('the current code signs in fully', async () => {
    const { flow, backend, factorId, advance } = await enrolled()
    advance(30)
    await flow.signIn(EMAIL, PASSWORD)
    expect((await flow.verify(factorId, backend.codeFor(factorId))).status).toBe('ready')
  })

  it("accepts the previous 30-second window (clock drift) but not older codes", async () => {
    const { flow, backend, factorId, advance } = await enrolled()
    advance(120)
    await flow.signIn(EMAIL, PASSWORD)
    const now = Date.parse('2026-11-29T09:02:00Z')
    const stale = backend.codeFor(factorId, now - 90_000)
    await expect(flow.verify(factorId, stale)).rejects.toMatchObject({ code: 'invalid_code' })
    expect((await flow.verify(factorId, backend.codeFor(factorId, now - 30_000))).status).toBe('ready')
  })

  it('a code cannot be replayed', async () => {
    const { flow, backend, factorId, advance } = await enrolled()
    advance(30)
    await flow.signIn(EMAIL, PASSWORD)
    const c = backend.codeFor(factorId)
    await flow.verify(factorId, c)
    await flow.signOut()
    await flow.signIn(EMAIL, PASSWORD)
    await expect(flow.verify(factorId, c)).rejects.toMatchObject({ code: 'invalid_code' })
    expect((await flow.state()).status).toBe('challenge_mfa')
  })

  it('locks out guessing after 5 wrong codes', async () => {
    const { flow, backend, factorId, advance } = await enrolled()
    advance(30)
    await flow.signIn(EMAIL, PASSWORD)
    for (let i = 0; i < 5; i++) await expect(flow.verify(factorId, '000000')).rejects.toMatchObject({ code: 'invalid_code' })
    await expect(flow.verify(factorId, backend.codeFor(factorId))).rejects.toMatchObject({ code: 'rate_limited' })
  })

  it('signing out drops back to signed_out', async () => {
    const { flow, backend, factorId, advance } = await enrolled()
    advance(30)
    await flow.signIn(EMAIL, PASSWORD)
    await flow.verify(factorId, backend.codeFor(factorId))
    await flow.signOut()
    expect((await flow.state()).status).toBe('signed_out')
  })
})

describe('recovery codes (lost phone)', () => {
  it('a recovery code removes the old authenticator and leads to re-enrolment', async () => {
    const { flow, backend, codes, factorId } = await enrolled()
    await flow.signIn(EMAIL, PASSWORD)
    const state = await flow.useRecoveryCode(codes[3].toLowerCase())
    expect(state.status).toBe('enrol_mfa')
    expect(await backend.listTotpFactors()).toEqual([])
    expect(() => backend.codeFor(factorId)).toThrow()

    const e = await flow.startEnrolment()
    const fresh = await flow.finishEnrolment(e.factorId, backend.codeFor(e.factorId))
    expect((await flow.state()).status).toBe('ready')
    expect(fresh).not.toContain(codes[0])
  })

  it('each recovery code works once', async () => {
    const { flow, codes } = await enrolled()
    await flow.signIn(EMAIL, PASSWORD)
    await flow.useRecoveryCode(codes[0])
    await flow.signOut()
    await flow.signIn(EMAIL, PASSWORD)
    await expect(flow.useRecoveryCode(codes[0])).rejects.toMatchObject({ code: 'invalid_recovery_code' })
  })

  it('a made-up code is rejected and keeps the authenticator', async () => {
    const { flow, backend } = await enrolled()
    await flow.signIn(EMAIL, PASSWORD)
    await expect(flow.useRecoveryCode('ZZZZZ-ZZZZZ')).rejects.toMatchObject({ code: 'invalid_recovery_code' })
    expect(await backend.listTotpFactors()).toHaveLength(1)
    expect((await flow.state()).status).toBe('challenge_mfa')
  })

  it('new codes can only be made in a fully verified session, and replace the old ones', async () => {
    const { flow, backend, factorId, codes, advance } = await enrolled()
    await flow.signIn(EMAIL, PASSWORD)
    await expect(flow.regenerateRecoveryCodes()).rejects.toMatchObject({ code: 'not_signed_in' })
    advance(30)
    await flow.verify(factorId, backend.codeFor(factorId))
    const fresh = await flow.regenerateRecoveryCodes()
    expect(fresh).toHaveLength(10)
    await flow.signOut()
    await flow.signIn(EMAIL, PASSWORD)
    await expect(flow.useRecoveryCode(codes[0])).rejects.toMatchObject({ code: 'invalid_recovery_code' })
    expect((await flow.useRecoveryCode(fresh[0])).status).toBe('enrol_mfa')
  })
})
