import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { AuthProvider } from '../../src/auth/AuthProvider'
import { SignInScreen } from '../../src/auth/AuthScreens'
import { MemoryAuthBackend } from '../../src/auth/memoryBackend'
import { inviteMessage } from '../../src/lab/AdminSettings'
import { newReagent, reagentRow } from '../../src/domain/reagents'
import { ReagentPage, ReagentsPage } from '../../src/reagents/ReagentsPage'
import { SettingsPage } from '../../src/settings/SettingsPage'
import { LocalCache } from '../../src/storage/cache'
import { FolderStore } from '../../src/storage/folder/folderStore'
import type { Row } from '../../src/storage/kinds'
import { Storage } from '../../src/storage/storage'
import { StorageProvider } from '../../src/storage/StorageProvider'
import { freshDb, USER_A, USER_B, type Db } from '../db/pg'
import { memoryHandleStore } from '../fakes/fakeFs'
import { PgliteRemote } from '../fakes/pgliteRemote'

// The screens of a lab, clicked through against the real database: A is the
// admin, B a labmate.

const LAB = '10000000-0000-4000-8000-000000000001'
let db: Db
let n = 0

async function phone(user: string) {
  const folder = new FolderStore(memoryHandleStore(), { supported: false, picker: async () => Promise.reject(new Error()) })
  const s = new Storage(await LocalCache.open(`labui-${n++}`), folder, new PgliteRemote(db, user))
  await s.syncNow()
  return s
}

const app = (storage: Storage, path: string) =>
  render(
    <AuthProvider backend={new MemoryAuthBackend()}>
      <StorageProvider storage={storage}>
        <MemoryRouter initialEntries={[path]}>
          <Routes>
            <Route path="/settings/:section" element={<SettingsPage />} />
            <Route path="/reagents" element={<ReagentsPage />} />
            <Route path="/reagents/:id" element={<ReagentPage />} />
          </Routes>
        </MemoryRouter>
      </StorageProvider>
    </AuthProvider>,
  )

beforeEach(async () => {
  vi.spyOn(window, 'confirm').mockReturnValue(true)
  db = await freshDb()
  await db.exec(`insert into admins values ('${USER_A}');
    update profiles set display_name = 'Lena' where id = '${USER_B}'`)
})
const oneLab = () => db.exec(`insert into labs (id, name) values ('${LAB}', 'Malaria lab'); insert into lab_members (user_id, lab_id) values ('${USER_A}', '${LAB}'), ('${USER_B}', '${LAB}')`)

it('an admin makes a lab, moves somebody into it and invites another', async () => {
  const user = userEvent.setup()
  app(await phone(USER_A), '/settings/admin')
  await user.click(await screen.findByRole('button', { name: 'New lab' }))
  await user.type(screen.getByLabelText('Name'), 'Malaria lab')
  await user.click(screen.getByRole('button', { name: 'Save' }))
  await screen.findByRole('button', { name: 'Change Malaria lab' })

  await user.click(screen.getByRole('button', { name: 'Change Lena' }))
  await user.selectOptions(screen.getByLabelText('Lab'), 'Malaria lab')
  expect(await screen.findByRole('region', { name: 'Malaria lab' })).toHaveTextContent('Lena')
  await user.click(screen.getByRole('button', { name: /close/i }))

  await user.click(screen.getByRole('button', { name: 'Invite someone' }))
  await user.type(screen.getByLabelText('Email'), 'jonas@example.org')
  await user.selectOptions(screen.getByLabelText('Lab'), 'Malaria lab')
  await user.click(screen.getByRole('button', { name: 'Make the invitation' }))
  expect(await screen.findByText(/^[0-9A-Z]{4}-[0-9A-Z]{4}-[0-9A-Z]{4}$/)).toBeInTheDocument()
  const inv = await db.query<{ email: string; code_hash: string }>('select email, code_hash from invitations')
  expect(inv.rows[0].email).toBe('jonas@example.org')
  expect(await screen.findByText(/Invitation · Malaria lab/)).toBeInTheDocument()
})

it('hides Admin from everybody else, and refuses it at its address', async () => {
  await oneLab()
  app(await phone(USER_B), '/settings/admin')
  expect(await screen.findByText('Only an admin sees this page.')).toBeInTheDocument()
  expect(screen.queryByRole('link', { name: /^Admin/ })).toBeNull()
})

it('saves your name and what goes into the library by itself', async () => {
  const user = userEvent.setup()
  await oneLab()
  app(await phone(USER_A), '/settings/lab')
  const name = await screen.findByRole('textbox', { name: 'Your name' })
  await user.type(name, 'Ada')
  await user.click(screen.getByRole('button', { name: 'Save' }))
  await screen.findByText('Your name is saved.')
  await user.click(screen.getByLabelText('Plasmids'))
  await waitFor(async () => {
    expect((await db.query<{ auto_kinds: string[] }>('select auto_kinds from lab_members where user_id = $1', [USER_A])).rows[0].auto_kinds).toEqual(['plasmids'])
    expect((await db.query<{ display_name: string }>('select display_name from profiles where id = $1', [USER_A])).rows[0].display_name).toBe('Ada')
  })
})

it('puts a reagent in the library from its page, and the labmate sees whose it is', async () => {
  const user = userEvent.setup()
  await oneLab()
  const b = await phone(USER_B)
  const r = newReagent('Percoll', {})
  await b.save('reagents', reagentRow(r) as Row)
  const page = app(b, `/reagents/${r.id}`)
  await screen.findByText('Only you see this.')
  await user.click(screen.getByRole('button', { name: 'Put it in the lab library' }))
  await screen.findByRole('button', { name: 'Take it out of the library' })
  page.unmount()

  const list = app(await phone(USER_A), '/reagents')
  const row = await screen.findByRole('link', { name: /Percoll/ })
  expect(within(row).getByText('Lena')).toBeInTheDocument()
  list.unmount()
})

it('says nothing about a lab to somebody without one', async () => {
  const b = await phone(USER_B)
  const r = newReagent('Percoll', {})
  await b.save('reagents', reagentRow(r) as Row)
  app(b, `/reagents/${r.id}`)
  await screen.findByRole('heading', { name: 'Percoll' })
  expect(screen.queryByText('Only you see this.')).toBeNull()
})

it('takes a code from the link, makes the account and signs in', async () => {
  const user = userEvent.setup()
  const backend = new MemoryAuthBackend()
  const accept = vi.fn(async (email: string, _code: string, password: string) => void (await backend.signUp(email, password)))
  Object.assign(backend, { acceptCode: accept })
  window.location.hash = '#invite=K7QM-4XWD-9TRA'
  render(
    <AuthProvider backend={backend}>
      <SignInScreen allowSignUp={false} />
    </AuthProvider>,
  )
  expect(await screen.findByLabelText('Code')).toHaveValue('K7QM-4XWD-9TRA')
  await user.type(screen.getByLabelText('Email'), 'Jonas@example.org')
  await user.type(screen.getByLabelText('New password'), 'merozoite 2026')
  await user.click(screen.getByRole('button', { name: 'Continue' }))
  await waitFor(() => expect(accept).toHaveBeenCalledWith('jonas@example.org', 'K7QM-4XWD-9TRA', 'merozoite 2026'))
  await waitFor(() => expect(window.location.hash).toBe(''))
})

it('writes a message with everything somebody needs', () => {
  const m = inviteMessage({ kind: 'invite', code: 'K7QM-4XWD-9TRA', email: 'jonas@example.org', until: new Date('2026-12-30T12:00:00') }, 'https://example.org/axolotl/')
  expect(m).toContain('https://example.org/axolotl/#invite=K7QM-4XWD-9TRA')
  expect(m).toContain('jonas@example.org')
  expect(m).toContain('30 Dec')
})

it('gives the admin half of the cloud and divides the rest over everybody else', async () => {
  const C = '00000000-0000-4000-8000-00000000000c'
  const D = '00000000-0000-4000-8000-00000000000d'
  await db.exec(`insert into auth.users (id, email) values ('${C}', 'c@x.org'), ('${D}', 'd@x.org');
    update profiles set display_name = 'Jonas' where id = '${C}';
    update profiles set display_name = 'Gone', deactivated_at = now() where id = '${D}'`)
  const admin = await phone(USER_A)
  await admin.save('reagents', reagentRow(newReagent('Percoll')) as Row)
  await admin.syncNow()

  const view = app(admin, '/settings/admin')
  const row = async (name: string) => (await screen.findByRole('button', { name: `Change ${name}` })).closest('tr')!
  expect(await row('a@x.org')).toHaveTextContent(/1 kB of 250 MB/)
  // A nearly empty share is a nearly empty bar, also for the fullest account.
  const bar = within(await row('a@x.org')).getByRole('img', { name: 'less than 1% of their share used' }).firstElementChild as HTMLElement
  expect(parseFloat(bar.style.width)).toBeLessThan(1)
  expect(await row('Lena')).toHaveTextContent('0 kB of 125 MB')
  expect(await row('Jonas')).toHaveTextContent('0 kB of 125 MB')
  expect(await row('Gone')).not.toHaveTextContent('of 125 MB')
  view.unmount()

  const own = app(admin, '/settings/backup')
  expect(await screen.findByText(/^1 kB of your 250 MB$/)).toBeInTheDocument()
  own.unmount()
  app(await phone(USER_B), '/settings/backup')
  expect(await screen.findByText(/^0 kB of your 125 MB$/)).toBeInTheDocument()
})
