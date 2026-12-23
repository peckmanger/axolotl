import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Gate } from '../../src/App'
import { AuthProvider } from '../../src/auth/AuthProvider'
import { AuthError } from '../../src/auth/backend'
import { MemoryAuthBackend } from '../../src/auth/memoryBackend'
import type { Services } from '../../src/lib/services'
import { alertsFor } from '../../src/domain/alerts'
import { LocalCache } from '../../src/storage/cache'
import { FolderStore } from '../../src/storage/folder/folderStore'
import { Storage } from '../../src/storage/storage'
import { LAB_WAITING, type Waiting } from '../../src/storage/sync/labSync'
import { SignUpPreview } from '../../src/welcome/SignUpPreview'
import { readProgress } from '../../src/welcome/progress'
import { freshDb, USER_A, USER_B, type Db } from '../db/pg'
import { memoryHandleStore } from '../fakes/fakeFs'
import { PgliteRemote } from '../fakes/pgliteRemote'

// The guided sign-up, clicked through: a pretend sign-in server that takes
// one invitation, and the real database behind the last step.

const CODE = 'K7QM-4XWD-9TRA'
const EMAIL = 'lena@example.org'
const PASSWORD = 'correct-horse-7'
const [LAB1, LAB2] = ['10000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000002']

class Inviting extends MemoryAuthBackend {
  used = false
  async acceptCode(email: string, code: string, password: string) {
    if (this.used) throw new AuthError('invalid_code', 'This code was used already.')
    if (code !== CODE || email !== EMAIL) throw new AuthError('invalid_code', 'This code does not fit this email address.')
    this.used = true
    await this.signUp(email, password)
    this.users.get(email)!.id = USER_B
    await this.signOut()
  }
}

let db: Db
let n = 0
const storageFor = async (user: string) => {
  const folder = new FolderStore(memoryHandleStore(), { supported: false, picker: async () => Promise.reject(new Error()) })
  return new Storage(await LocalCache.open(`reg-${n++}`), folder, new PgliteRemote(db, user))
}
const open = (backend: MemoryAuthBackend) => {
  const services = { mode: 'supabase', auth: backend, push: null, openStorage: () => storageFor(USER_B) } as unknown as Services
  return render(
    <AuthProvider backend={backend}>
      <Gate services={services} />
    </AuthProvider>,
  )
}
const press = async (name: string | RegExp) => userEvent.click(await screen.findByRole('button', { name }))
const title = (name: string) => screen.findByRole('heading', { level: 1, name })
const ownWindow = (on: boolean) => vi.stubGlobal('matchMedia', (q: string) => ({ matches: on && q.includes('standalone'), addEventListener() {}, removeEventListener() {} }))

beforeEach(async () => {
  localStorage.clear()
  history.replaceState(null, '', '/')
  ownWindow(false)
  db = await freshDb()
  await db.exec(`insert into labs (id, name) values ('${LAB1}', 'Malaria lab'), ('${LAB2}', 'Yeast lab');
    insert into lab_members (user_id, lab_id) values ('${USER_B}', '${LAB1}'); insert into admins values ('${USER_A}')`)
})
afterEach(() => vi.unstubAllGlobals())

const toAccount = async () => {
  await press('Get started')
  await title('Stay signed in')
  await press(/It is set|Carry on in this browser/)
  await title('Install the app')
  await press(/It is installed|Carry on/)
  await title('Open the app')
  await press('Carry on in this tab instead')
  await title('Create your account')
}
const fill = async (email: string) => {
  await userEvent.clear(screen.getByLabelText('Email'))
  await userEvent.type(screen.getByLabelText('Email'), email)
  await userEvent.clear(screen.getByLabelText('New password'))
  await userEvent.type(screen.getByLabelText('New password'), PASSWORD)
  await press('Continue')
}

it('goes from the invitation link to the open account in seven steps', async () => {
  history.replaceState(null, '', `/#invite=${CODE}`)
  const backend = new Inviting()
  open(backend)
  await title('Welcome')
  expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '0')
  await toAccount()
  expect(screen.getByLabelText('Code')).toHaveValue(CODE)

  await fill('someone@example.org')
  expect(await screen.findByRole('alert')).toHaveTextContent('does not fit this email')
  await fill(EMAIL)

  await title('Second factor')
  expect(location.hash).toBe('')
  expect(readProgress()).toEqual({ step: 5 })
  await screen.findByTestId('totp-secret')
  const factor = (await backend.listTotpFactors())[0]
  await userEvent.type(screen.getByLabelText('6-digit code'), backend.codeFor(factor.id))
  await press('Verify and turn on')
  await title('Save these codes')
  expect(screen.getByRole('button', { name: 'Continue' })).toBeDisabled()
  await userEvent.click(screen.getByRole('checkbox'))
  await press('Continue')

  await title('Your name and lab')
  const lab = await screen.findByLabelText('Your lab')
  expect(lab).toHaveValue(LAB1)
  await userEvent.type(screen.getByLabelText('Your name'), 'Lena')
  await userEvent.selectOptions(lab, 'Yeast lab')
  expect(screen.getByText(/has to let you into Yeast lab/)).toBeInTheDocument()
  await userEvent.click(screen.getByRole('radio', { name: /Sloth/ }))
  await press('Finish')
  await waitFor(() => expect(screen.getByText('Welcome. Your bench is ready.')).toBeInTheDocument(), { timeout: 5000 })
  const me = (await db.query<{ display_name: string; wants_lab: string; avatar: { animal: string } }>(`select display_name, wants_lab, avatar from profiles where id = '${USER_B}'`)).rows[0]
  expect(me).toMatchObject({ display_name: 'Lena', wants_lab: LAB2, avatar: { animal: 'sloth' } })
  expect(readProgress()).toBeNull()
}, 20_000)

it('says so when a code was used already', async () => {
  const backend = new Inviting()
  backend.used = true
  open(backend)
  await toAccount()
  await userEvent.type(screen.getByLabelText('Code'), CODE)
  await fill(EMAIL)
  expect(await screen.findByRole('alert')).toHaveTextContent('used already')
})

it('the installed app carries on at the account, with the code from the browser', async () => {
  localStorage.setItem('axolotl:welcome', JSON.stringify({ step: 3, code: CODE }))
  ownWindow(true)
  open(new Inviting())
  await title('Create your account')
  expect(screen.getByLabelText('Code')).toHaveValue(CODE)
  expect(screen.queryByRole('button', { name: 'Back' })).toBeNull()
})

it('a tab left behind does not ask for a second authenticator', async () => {
  localStorage.setItem('axolotl:welcome', JSON.stringify({ step: 3, code: CODE }))
  const backend = new Inviting()
  open(backend)
  await title('Open the app')
  await act(async () => {
    await backend.acceptCode(EMAIL, CODE, PASSWORD)
    await backend.signIn(EMAIL, PASSWORD)
  })
  expect(await screen.findByText(/You can close this tab/)).toBeInTheDocument()
  expect(await backend.listTotpFactors()).toHaveLength(0)
})

it('shows sign-in where somebody has signed in before, and on request', async () => {
  localStorage.setItem('axolotl:known-device', '1')
  const first = open(new Inviting())
  await title('Sign in')
  await press('I am new here')
  await title('Welcome')
  first.unmount()
  localStorage.clear()
  open(new Inviting())
  await title('Welcome')
  await press('I already have an account')
  await title('Sign in')
})

it('without invitations there is no guided sign-up', async () => {
  open(new MemoryAuthBackend())
  await title('Sign in')
})

it('the preview runs all seven steps without a server', async () => {
  const close = vi.fn()
  render(<SignUpPreview onClose={close} />)
  await press('What is Axolotl?')
  await title('What Axolotl is')
  await press('Get started')
  await press('It is set')
  await press('Install Axolotl')
  await press('Carry on in this tab instead')
  await press('Continue')
  await waitFor(() => expect(screen.getByRole('button', { name: 'Verify and turn on' })).toBeEnabled())
  await press('Verify and turn on')
  await userEvent.click(await screen.findByRole('checkbox'))
  await press('Continue')
  await press('Finish')
  await waitFor(() => expect(screen.getByText('Welcome. Your bench is ready.')).toBeInTheDocument(), { timeout: 5000 })
  await press('Launch Axolotl')
  expect(close).toHaveBeenCalled()
  expect(readProgress()).toBeNull()
}, 15_000)

it('tells an admin, and nobody else, that somebody waits', async () => {
  await db.exec(`update profiles set wants_lab = '${LAB2}', display_name = 'Lena' where id = '${USER_B}'`)
  const [admin, member] = [await storageFor(USER_A), await storageFor(USER_B)]
  await admin.syncNow()
  await member.syncNow()
  const waiting = await admin.cache.getMeta<Waiting[]>(LAB_WAITING)
  expect(waiting).toEqual([{ id: USER_B, name: 'Lena', lab: LAB2 }])
  expect(await member.cache.getMeta(LAB_WAITING)).toBeUndefined()
  const nothing = { today: '2026-12-23', reagents: [], lots: [], lines: [], logs: [], tasks: [] }
  expect(alertsFor({ ...nothing, waiting })[0]).toMatchObject({ text: '1 person waits for a lab', to: '/settings/admin' })

  await admin.lab!.remote.call('admin_move', { p_user: USER_B, p_lab: LAB2 })
  await admin.lab!.refresh()
  expect(await admin.cache.getMeta(LAB_WAITING)).toEqual([])
})
