import { handlePeople, hashInviteCode, isWellFormedInviteCode, newInviteCode, type Invitation, type PeopleStore } from '../../supabase/functions/_shared/people'

// What the people function does with a code, without a server.

const PASSWORD = 'gametocytes 2026'
const USER = '00000000-0000-4000-8000-00000000000b'

async function setup(inv: Partial<Invitation> = {}, over: Partial<PeopleStore> = {}) {
  const code = newInviteCode()
  const open: Invitation | null = { id: 'i1', kind: 'invite', email: 'lena@example.org', lab_id: 'lab1', user_id: null, wipe_mfa: false, ...inv }
  const hash = await hashInviteCode(open.email, code)
  let spent = false
  const did: string[] = []
  const store: PeopleStore = {
    claim: async (email, h) => (!spent && email === open.email && h === hash ? ((spent = true), open) : null),
    release: async () => void ((spent = false), did.push('release')),
    createUser: async (email) => (did.push(`create ${email}`), 'new-user'),
    joinLab: async (u, l) => void did.push(`join ${u} ${l}`),
    setPassword: async (u) => void did.push(`password ${u}`),
    removeAuthenticators: async (u) => void did.push(`mfa ${u}`),
    setActiveAsCaller: async (u, on) => void did.push(`active ${u} ${on}`),
    setBanned: async (u, b) => void did.push(`banned ${u} ${b}`),
    ...over,
  }
  const accept = (patch: Record<string, unknown> = {}) => handlePeople(store, { action: 'accept', email: 'Lena@Example.org ', code: code.toLowerCase().replace(/-/g, ' '), password: PASSWORD, ...patch })
  return { accept, store, did }
}

it('makes the account and puts it in the lab, once', async () => {
  const { accept, did } = await setup()
  expect(await accept()).toEqual({ ok: true, kind: 'invite' })
  expect(did).toEqual(['create lena@example.org', 'join new-user lab1'])
  expect(await accept()).toEqual({ ok: false, error: 'invalid' })
})

it('refuses another address, a wrong code and a weak password without spending the code', async () => {
  const { accept, did } = await setup()
  expect(await accept({ email: 'other@example.org' })).toEqual({ ok: false, error: 'invalid' })
  expect(await accept({ code: newInviteCode() })).toEqual({ ok: false, error: 'invalid' })
  expect(await accept({ code: 'short' })).toEqual({ ok: false, error: 'malformed' })
  expect(await accept({ password: 'short1' })).toEqual({ ok: false, error: 'weak_password' })
  expect(did).toEqual([])
  expect(await accept()).toMatchObject({ ok: true })
})

it('gives the code back when the account could not be made', async () => {
  const { accept, store, did } = await setup()
  const create = store.createUser
  store.createUser = async () => Promise.reject(new Error('down'))
  expect(await accept()).toEqual({ ok: false, error: 'failed' })
  store.createUser = create
  expect(await accept()).toMatchObject({ ok: true })
  expect(did[0]).toBe('release')
})

it('resets a password, and the authenticator only when asked to', async () => {
  const a = await setup({ kind: 'reset', user_id: USER })
  expect(await a.accept()).toEqual({ ok: true, kind: 'reset' })
  expect(a.did).toEqual([`password ${USER}`])
  const b = await setup({ kind: 'reset', user_id: USER, wipe_mfa: true })
  await b.accept()
  expect(b.did).toEqual([`password ${USER}`, `mfa ${USER}`])
})

it('asks the database first before it closes an account', async () => {
  const { store, did } = await setup()
  expect(await handlePeople(store, { action: 'deactivate', user: USER })).toEqual({ ok: true })
  expect(did).toEqual([`active ${USER} false`, `banned ${USER} true`])
  const refused = await setup({}, { setActiveAsCaller: async () => Promise.reject(new Error('only an admin')) })
  expect(await handlePeople(refused.store, { action: 'deactivate', user: USER })).toEqual({ ok: false, error: 'refused' })
  expect(refused.did).toEqual([])
  expect(await handlePeople(store, { action: 'listUsers' })).toEqual({ ok: false, error: 'malformed' })
})

it('makes codes that can be read aloud', () => {
  const c = newInviteCode()
  expect(c).toMatch(/^[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}$/)
  expect(isWellFormedInviteCode(c.replace(/0/g, 'o').replace(/1/g, 'l'))).toBe(true)
})
