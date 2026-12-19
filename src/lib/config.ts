// Reads the Supabase settings from .env.local and tidies the usual copy-paste
// mistakes, so a wrong value gives a clear message instead of a server error.

export interface SupabaseSettings {
  url: string
  key: string
}

export type ConfigResult =
  | { ok: true; demo: true; site?: boolean }
  | { ok: true; demo: false; supabase: SupabaseSettings }
  | { ok: false; problems: string[] }

const unquote = (v: string | undefined) => (v ?? '').trim().replace(/^['"]|['"]$/g, '').trim()

/**
 * Supabase wants the bare project address, e.g. https://abcd.supabase.co.
 * Copies often carry /rest/v1/ or a trailing slash, which makes every auth
 * request fail with "Invalid path specified in request URL".
 */
export function normaliseSupabaseUrl(raw: string | undefined): { url: string } | { problem: string } {
  const value = unquote(raw)
  if (!value) return { problem: 'VITE_SUPABASE_URL is empty.' }
  let parsed: URL
  try {
    parsed = new URL(/^https?:\/\//i.test(value) ? value : `https://${value}`)
  } catch {
    return { problem: `VITE_SUPABASE_URL is not a web address: "${value}". It should look like https://abcdefghijklmnopqrst.supabase.co` }
  }
  const local = parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1'
  if (!local && parsed.protocol !== 'https:') return { problem: 'VITE_SUPABASE_URL must start with https://' }
  if (parsed.hostname === 'supabase.com' || parsed.hostname.endsWith('.supabase.com')) {
    return { problem: 'VITE_SUPABASE_URL is the dashboard address. Use the Project URL instead: https://<project id>.supabase.co' }
  }
  return { url: parsed.origin }
}

export function readConfig(env: Record<string, string | undefined>): ConfigResult {
  // VITE_DEMO_SITE is the public demo (V2.7.0): demo data, signed in already,
  // and nothing can be changed. VITE_DEMO alone is the development sandbox.
  if (env.VITE_DEMO_SITE === '1') return { ok: true, demo: true, site: true }
  if (env.VITE_DEMO === '1') return { ok: true, demo: true }
  const problems: string[] = []
  const url = normaliseSupabaseUrl(env.VITE_SUPABASE_URL)
  if ('problem' in url) problems.push(url.problem)
  const key = unquote(env.VITE_SUPABASE_ANON_KEY)
  if (!key) problems.push('VITE_SUPABASE_ANON_KEY is empty.')
  else if (/^sb_secret_/.test(key) || /service_role/.test(decodeRole(key))) {
    problems.push('VITE_SUPABASE_ANON_KEY is the secret (service_role) key. Use the publishable / anon key, and keep the secret key out of the app.')
  } else if (!/^sb_publishable_/.test(key) && !/^eyJ/.test(key)) {
    problems.push('VITE_SUPABASE_ANON_KEY does not look like a Supabase key. It starts with sb_publishable_ or eyJ.')
  }
  if (problems.length || 'problem' in url) return { ok: false, problems }
  return { ok: true, demo: false, supabase: { url: url.url, key } }
}

/** The role inside a legacy JWT key, without verifying it. */
function decodeRole(key: string): string {
  try {
    const payload = key.split('.')[1]
    return JSON.parse(atob(payload.replace(/-/g, '+').replace(/_/g, '/'))).role ?? ''
  } catch {
    return ''
  }
}

export const config = readConfig(import.meta.env as Record<string, string | undefined>)
