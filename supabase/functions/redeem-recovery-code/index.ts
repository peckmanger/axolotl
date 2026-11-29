// Edge function: spend a recovery code and remove the lost authenticator.
// Deploy: npx supabase functions deploy redeem-recovery-code
// SUPABASE_URL, SUPABASE_ANON_KEY and SUPABASE_SERVICE_ROLE_KEY are provided by Supabase.
import { createClient } from 'npm:@supabase/supabase-js@2'
import { redeemRecoveryCode, type RecoveryStore } from '../_shared/recovery.ts'

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } })

  const jwt = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '')
  const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
    auth: { persistSession: false, autoRefreshToken: false },
  })
  const { data: userData, error: userError } = await admin.auth.getUser(jwt)
  if (userError || !userData.user) return json({ ok: false, error: 'unauthorised' }, 401)

  const { code } = (await req.json().catch(() => ({}))) as { code?: string }

  const store: RecoveryStore = {
    async consume(userId, codeHash) {
      const { data, error } = await admin
        .from('mfa_recovery_codes')
        .update({ used_at: new Date().toISOString() })
        .eq('owner', userId)
        .eq('code_hash', codeHash)
        .is('used_at', null)
        .select('id')
      if (error) throw error
      return (data ?? []).length === 1
    },
    async remaining(userId) {
      const { count, error } = await admin
        .from('mfa_recovery_codes')
        .select('id', { count: 'exact', head: true })
        .eq('owner', userId)
        .is('used_at', null)
      if (error) throw error
      return count ?? 0
    },
    async listTotpFactorIds(userId) {
      const { data, error } = await admin.auth.admin.mfa.listFactors({ userId })
      if (error) throw error
      return data.factors.filter((f) => f.factor_type === 'totp').map((f) => f.id)
    },
    async deleteFactor(userId, id) {
      const { error } = await admin.auth.admin.mfa.deleteFactor({ userId, id })
      if (error) throw error
    },
  }

  const result = await redeemRecoveryCode(store, userData.user.id, code ?? '')
  return json(result, result.ok ? 200 : 400)
})
