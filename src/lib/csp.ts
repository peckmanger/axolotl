// The Content Security Policy for the built app.
//
// GitHub Pages cannot send response headers, so the policy goes into
// index.html as a <meta> tag at build time (see vite.config.ts). It is the
// second line of defence behind React's escaping: if anything ever managed to
// inject markup, the browser would still refuse to run a script that is not
// one of the app's own files, and would refuse to send data anywhere except
// this site and the project's own Supabase.
//
//   script-src 'self'          no inline script, no eval, no CDN
//   connect-src                only this site and the one Supabase project
//   style-src 'unsafe-inline'  inline styles only (the A4 print page carries
//                              its own <style>); styles cannot run code
//   img-src data: blob:        the authenticator QR code is a data: image, and
//                              an attachment read out of the Mac folder is a
//                              blob: one. Neither can run anything.
//
// Two directives are ignored in a <meta> tag and cannot be set on GitHub
// Pages: frame-ancestors (main.tsx refuses to run inside a frame instead) and
// report-uri.

export function contentSecurityPolicy(supabaseUrl: string | undefined): string {
  const supabase = originOf(supabaseUrl)
  const directives: Record<string, string> = {
    'default-src': "'self'",
    'script-src': "'self'",
    'style-src': "'self' 'unsafe-inline'",
    'img-src': "'self' data: blob:",
    'font-src': "'self' data:",
    'connect-src': ["'self'", supabase].filter(Boolean).join(' '),
    'worker-src': "'self'",
    'manifest-src': "'self'",
    'frame-src': "'self'",
    'object-src': "'none'",
    'base-uri': "'self'",
    'form-action': "'self'",
  }
  return Object.entries(directives)
    .map(([k, v]) => `${k} ${v}`)
    .join('; ')
}

/** Just the https origin of the Supabase address (config.ts gives the friendly errors). */
function originOf(raw: string | undefined): string {
  const value = (raw ?? '').trim().replace(/^['"]|['"]$/g, '')
  if (!value) return ''
  try {
    const u = new URL(/^https?:\/\//i.test(value) ? value : `https://${value}`)
    return u.protocol === 'https:' ? u.origin : ''
  } catch {
    return ''
  }
}
