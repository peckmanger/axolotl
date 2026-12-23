import { createClient } from '@supabase/supabase-js'
import { createSupabaseRemote } from '../../src/storage/sync/remote'

// Which requests ask for the lab's items. The whole separation rests on this:
// your own requests never carry the header, the lab's always do.

function setup(reply: (url: URL) => { status?: number; body: unknown }) {
  const seen: { url: URL; method: string; scope: string | null }[] = []
  const fetch: typeof globalThis.fetch = async (input, init) => {
    const url = new URL(String(input instanceof Request ? input.url : input))
    seen.push({ url, method: init?.method ?? 'GET', scope: new Headers(init?.headers).get('x-axolotl-scope') })
    const r = reply(url)
    return new Response(JSON.stringify(r.body), { status: r.status ?? 200, headers: { 'Content-Type': 'application/json' } })
  }
  const remote = createSupabaseRemote(createClient('https://x.supabase.co', 'anon', { global: { fetch }, auth: { persistSession: false } }))
  return { remote, seen }
}

it('marks the lab\'s requests and leaves your own unmarked', async () => {
  const { remote, seen } = setup(() => ({ body: [] }))
  await remote.changesSince('plasmids', null, 10)
  await remote.listIds('plasmids')
  expect(seen.map((s) => s.scope)).toEqual([null, null])
  seen.length = 0
  await remote.lab!.changesSince('plasmids', 'me', null, 10)
  await remote.lab!.listIds('plasmids', 'me')
  expect(seen.map((s) => s.scope)).toEqual(['lab', 'lab'])
  expect(seen.every((s) => s.url.searchParams.get('owner') === 'neq.me')).toBe(true)
})

it('sends a change to a labmate\'s item as such, without an owner', async () => {
  const { remote, seen } = setup(() => ({ body: { id: 'p', updated_at: 'x' } }))
  await remote.lab!.upsert('plasmids', { id: 'p', name: 'x' })
  expect(seen[0]).toMatchObject({ method: 'POST', scope: 'lab' })
  await remote.upsert('plasmids', { id: 'p', name: 'x' })
  expect(seen[1].scope).toBeNull()
})

it('takes a database without labs for no lab, not for an error', async () => {
  const { remote } = setup(() => ({ status: 404, body: { code: 'PGRST202', message: 'Could not find the function' } }))
  expect(await remote.lab!.state()).toBeNull()
})
