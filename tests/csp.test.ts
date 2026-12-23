import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { contentSecurityPolicy } from '../src/lib/csp'

// The policy that goes into the built index.html (GitHub Pages can't send headers).

const lookup = ['https://api.crossref.org', 'https://www.ebi.ac.uk']
const parse = (p: string) => Object.fromEntries(p.split('; ').map((d) => [d.split(' ')[0], d.split(' ').slice(1)]))

describe('Content Security Policy', () => {
  it('runs only the app’s own scripts: no inline script, no eval, no CDN', () => {
    const p = parse(contentSecurityPolicy('https://abcdefghijklmnopqrst.supabase.co'))
    expect(p['script-src']).toEqual(["'self'"])
    expect(p['default-src']).toEqual(["'self'"])
    expect(p['object-src']).toEqual(["'none'"])
    expect(p['base-uri']).toEqual(["'self'"])
  })

  it('lets data go only to this site, the one Supabase project and the two paper catalogues', () => {
    expect(parse(contentSecurityPolicy('https://abcdefghijklmnopqrst.supabase.co/rest/v1/'))['connect-src']).toEqual(["'self'", 'https://abcdefghijklmnopqrst.supabase.co', ...lookup])
    expect(parse(contentSecurityPolicy(undefined))['connect-src']).toEqual(["'self'", ...lookup])
    expect(parse(contentSecurityPolicy('http://evil.example'))['connect-src']).toEqual(["'self'", ...lookup])
  })

  it('is added to index.html by the build', () => {
    expect(readFileSync(join(__dirname, '../vite.config.ts'), 'utf8')).toMatch(/http-equiv': 'Content-Security-Policy'/)
  })

  it('the service worker caches only the app’s own files, never Supabase answers', () => {
    const config = readFileSync(join(__dirname, '../vite.config.ts'), 'utf8').replace(/\/\/.*$/gm, '')
    expect(config).not.toMatch(/runtimeCaching/)
    expect(config).toMatch(/globPatterns: \['\*\*\/\*\.\{js,css,html,svg,png,woff2\}'\]/)
  })
})
