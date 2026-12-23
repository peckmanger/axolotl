// Edge function: takes an invitation, and closes or reopens an account.
// Deployed by .github/workflows/deploy-push-function.yml, without the
// gateway's own token check: somebody accepting an invitation is not signed
// in yet. What each action needs is checked in _shared/people.ts and, for an
// admin's actions, in the database as the person asking.
// SUPABASE_URL, SUPABASE_ANON_KEY and SUPABASE_SERVICE_ROLE_KEY are provided by Supabase.
import { createClient } from 'npm:@supabase/supabase-js@2'
import { handlePeople, type Invitation, type PeopleStore } from '../_shared/people.ts'

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  const json = (body: unknown) => new Response(JSON.stringify(body), { headers: { ...cors, 'Content-Type': 'application/json' } })
  const url = Deno.env.get('SUPABASE_URL')!
  const noSession = { persistSession: false, autoRefreshToken: false }
  const admin = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: noSession })
  const must = <T>(r: { data: T; error: unknown }): T => {
    if (r.error) throw r.error
    return r.data
  }

  const store: PeopleStore = {
    async claim(email, hash) {
      const rows = must(await admin.rpc('claim_invitation', { p_email: email, p_hash: hash })) as Invitation[] | null
      return rows?.[0] ?? null
    },
    async release(id) {
      must(await admin.rpc('release_invitation', { p_id: id }))
    },
    async createUser(email, password) {
      return must(await admin.auth.admin.createUser({ email, password, email_confirm: true })).user!.id
    },
    async joinLab(userId, labId) {
      must(await admin.from('lab_members').upsert({ user_id: userId, lab_id: labId }))
    },
    async setPassword(userId, password) {
      must(await admin.auth.admin.updateUserById(userId, { password }))
    },
    async removeAuthenticators(userId) {
      const { factors } = must(await admin.auth.admin.mfa.listFactors({ userId }))!
      for (const f of factors) must(await admin.auth.admin.mfa.deleteFactor({ userId, id: f.id }))
    },
    async setActiveAsCaller(userId, on) {
      const caller = createClient(url, Deno.env.get('SUPABASE_ANON_KEY')!, {
        auth: noSession,
        global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } },
      })
      must(await caller.rpc('admin_set_active', { p_user: userId, p_on: on }))
    },
    async setBanned(userId, banned) {
      must(await admin.auth.admin.updateUserById(userId, { ban_duration: banned ? '876000h' : 'none' }))
    },
  }

  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>
  try {
    return json(await handlePeople(store, body ?? {}))
  } catch (e) {
    console.error('people:', e instanceof Error ? e.message : 'failed')
    return json({ ok: false, error: 'failed' })
  }
})
