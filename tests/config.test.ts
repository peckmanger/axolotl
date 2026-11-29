import { normaliseSupabaseUrl, readConfig } from '../src/lib/config'

// The Supabase address and key come from a hand-edited file, so the usual
// copy-paste mistakes are fixed or explained instead of failing later.

describe('Supabase settings', () => {
  it.each([
    ['https://abcdefghijklmnopqrst.supabase.co', 'https://abcdefghijklmnopqrst.supabase.co'],
    ['https://abcdefghijklmnopqrst.supabase.co/', 'https://abcdefghijklmnopqrst.supabase.co'],
    ['https://abcdefghijklmnopqrst.supabase.co/rest/v1/', 'https://abcdefghijklmnopqrst.supabase.co'],
    ['https://abcdefghijklmnopqrst.supabase.co/auth/v1', 'https://abcdefghijklmnopqrst.supabase.co'],
    ['"https://abcdefghijklmnopqrst.supabase.co"', 'https://abcdefghijklmnopqrst.supabase.co'],
    ['  abcdefghijklmnopqrst.supabase.co ', 'https://abcdefghijklmnopqrst.supabase.co'],
    ['http://localhost:54321', 'http://localhost:54321'],
  ])('%s → %s', (raw, url) => {
    expect(normaliseSupabaseUrl(raw)).toEqual({ url })
  })

  it('explains addresses that cannot work', () => {
    expect(normaliseSupabaseUrl('')).toMatchObject({ problem: expect.stringMatching(/empty/) })
    expect(normaliseSupabaseUrl('http://abcd.supabase.co')).toMatchObject({ problem: expect.stringMatching(/https/) })
    expect(normaliseSupabaseUrl('https://supabase.com/dashboard/project/abcd')).toMatchObject({ problem: expect.stringMatching(/dashboard/) })
    expect(normaliseSupabaseUrl('https://exa mple')).toMatchObject({ problem: expect.stringMatching(/not a web address/) })
  })

  it('refuses the secret key and nonsense keys', () => {
    const url = 'https://abcdefghijklmnopqrst.supabase.co'
    const jwt = (role: string) => `eyJhbGciOiJIUzI1NiJ9.${btoa(JSON.stringify({ role }))}.sig`
    expect(readConfig({ VITE_SUPABASE_URL: url, VITE_SUPABASE_ANON_KEY: 'sb_secret_abc' })).toMatchObject({ ok: false, problems: [expect.stringMatching(/secret/)] })
    expect(readConfig({ VITE_SUPABASE_URL: url, VITE_SUPABASE_ANON_KEY: jwt('service_role') })).toMatchObject({ ok: false })
    expect(readConfig({ VITE_SUPABASE_URL: url, VITE_SUPABASE_ANON_KEY: 'hello' })).toMatchObject({ ok: false })
    expect(readConfig({ VITE_SUPABASE_URL: url, VITE_SUPABASE_ANON_KEY: jwt('anon') })).toMatchObject({ ok: true })
    expect(readConfig({ VITE_SUPABASE_URL: `${url}/rest/v1/`, VITE_SUPABASE_ANON_KEY: 'sb_publishable_x' })).toEqual({
      ok: true,
      demo: false,
      supabase: { url, key: 'sb_publishable_x' },
    })
  })

  it('demo mode needs no settings', () => {
    expect(readConfig({ VITE_DEMO: '1' })).toEqual({ ok: true, demo: true })
    expect(readConfig({})).toMatchObject({ ok: false, problems: [expect.any(String), expect.any(String)] })
  })
})
