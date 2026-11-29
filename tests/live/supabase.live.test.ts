// @vitest-environment node
import { createClient } from '@supabase/supabase-js'
import { Secret, TOTP } from 'otpauth'
import { createSupabaseAuthBackend } from '../../src/auth/supabaseBackend'
import { AuthFlow } from '../../src/auth/authFlow'

// Runs against a real Supabase project, only when these are set:
//   LIVE_SUPABASE_URL, LIVE_SUPABASE_ANON_KEY, LIVE_SUPABASE_SERVICE_ROLE_KEY
// Use a separate test project, not the one with your lab book: it creates and
// deletes a throwaway user. Run with:  npm run test:live

const url = process.env.LIVE_SUPABASE_URL
const anon = process.env.LIVE_SUPABASE_ANON_KEY
const service = process.env.LIVE_SUPABASE_SERVICE_ROLE_KEY
const live = url && anon && service ? describe : describe.skip

// supabase-js uses window.location in signUp's redirect; give it one in Node.
;(globalThis as { window?: unknown }).window ??= { location: { origin: 'http://localhost' } }

live('live Supabase: password + TOTP + RLS', () => {
  const admin = createClient(url!, service!, { auth: { persistSession: false } })
  const email = `axolotl-test-${Date.now()}@example.org`
  const password = 'live test password 42'
  let userId = ''

  beforeAll(async () => {
    const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true })
    if (error) throw error
    userId = data.user.id
  })
  afterAll(async () => {
    if (userId) await admin.auth.admin.deleteUser(userId)
  })

  it('enrols TOTP, reaches aal2, and RLS requires it', async () => {
    const client = createClient(url!, anon!, { auth: { persistSession: false } })
    const flow = new AuthFlow(createSupabaseAuthBackend(client))
    expect((await flow.signIn(email, password)).status).toBe('enrol_mfa')

    const t = crypto.randomUUID()
    const before = await client.from('tasks').insert({ id: t, title: 'aal1 write' })
    expect(before.error).not.toBeNull() // aal1 is not enough

    const e = await flow.startEnrolment()
    const code = new TOTP({ secret: Secret.fromBase32(e.secret) }).generate()
    const codes = await flow.finishEnrolment(e.factorId, code)
    expect(codes).toHaveLength(10)
    expect((await flow.state()).status).toBe('ready')

    const after = await client.from('tasks').insert({ id: t, title: 'aal2 write' }).select().single()
    expect(after.error).toBeNull()
    expect(after.data.owner).toBe(userId)
  })
})
