import { PGlite } from '@electric-sql/pglite'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'

// A real Postgres (PGlite, in-process) with the Supabase auth stub and every
// migration applied, so RLS policies and triggers are tested as written.

export const USER_A = '00000000-0000-4000-8000-00000000000a'
export const USER_B = '00000000-0000-4000-8000-00000000000b'

export async function freshDb() {
  const db = new PGlite()
  await db.exec(readFileSync(join(__dirname, 'supabaseStub.sql'), 'utf8'))
  const dir = join(__dirname, '../../supabase/migrations')
  for (const f of readdirSync(dir).sort()) await db.exec(readFileSync(join(dir, f), 'utf8'))
  await db.exec(`insert into auth.users (id, email) values ('${USER_A}', 'a@x.org'), ('${USER_B}', 'b@x.org')`)
  return db
}

export type Db = Awaited<ReturnType<typeof freshDb>>

/** Runs queries as an API user, like a request carrying that user's JWT. */
export async function as<T>(db: Db, who: { user?: string; aal?: 'aal1' | 'aal2'; role?: 'authenticated' | 'anon' | 'service_role' }, fn: () => Promise<T>): Promise<T> {
  const claims = who.user ? JSON.stringify({ sub: who.user, aal: who.aal ?? 'aal2', role: 'authenticated' }) : ''
  await db.query(`select set_config('request.jwt.claims', $1, false)`, [claims])
  await db.exec(`set role ${who.role ?? (who.user ? 'authenticated' : 'anon')}`)
  try {
    return await fn()
  } finally {
    await db.exec('reset role')
    await db.query(`select set_config('request.jwt.claims', '', false)`)
  }
}
