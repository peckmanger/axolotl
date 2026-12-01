import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Gate } from '../../src/App'
import { AuthProvider } from '../../src/auth/AuthProvider'
import { MemoryAuthBackend } from '../../src/auth/memoryBackend'
import type { Services } from '../../src/lib/services'
import { LocalCache } from '../../src/storage/cache'
import { FolderStore } from '../../src/storage/folder/folderStore'
import { Storage } from '../../src/storage/storage'
import { MemoryRemote } from '../../src/storage/sync/memoryRemote'
import { memoryHandleStore } from '../fakes/fakeFs'
import { noPush } from '../../src/notify/pushApi'

// The real screens, clicked through like a person would: create account,
// scan (we read the secret), type the code, save recovery codes, land in the app.

let n = 0
function services(auth: MemoryAuthBackend): Services {
  const remote = new MemoryRemote()
  return {
    auth,
    remote,
    push: noPush,
    mode: 'demo',
    async openStorage() {
      const cache = await LocalCache.open(`ui-test-${n++}`)
      const folder = new FolderStore(memoryHandleStore(), { supported: false, picker: async () => Promise.reject(new Error('no')) })
      return new Storage(cache, folder, remote)
    },
  }
}

function app(backend: MemoryAuthBackend) {
  return render(
    <AuthProvider backend={backend}>
      <Gate services={services(backend)} />
    </AuthProvider>,
  )
}

const PASSWORD = 'correct horse 42 battery'

describe('sign-in screens', () => {
  it('create account → TOTP → recovery codes → app', async () => {
    const user = userEvent.setup()
    const backend = new MemoryAuthBackend()
    app(backend)

    await user.click(await screen.findByRole('button', { name: 'Create account', pressed: false }))
    await user.type(screen.getByLabelText('Email'), 'paul@example.org')
    await user.type(screen.getByLabelText('Password'), 'short')
    expect(screen.getByText(/at least 12 characters/i)).toBeInTheDocument()
    expect(screen.getAllByRole('button', { name: 'Create account' }).at(-1)).toBeDisabled()
    await user.clear(screen.getByLabelText('Password'))
    await user.type(screen.getByLabelText('Password'), PASSWORD)
    await user.click(screen.getAllByRole('button', { name: 'Create account' }).at(-1)!)

    expect(await screen.findByRole('heading', { name: 'Set up two-factor sign-in' })).toBeInTheDocument()
    const secret = (await screen.findByTestId('totp-secret')).textContent!
    expect(secret).toMatch(/^[A-Z2-7]+$/)
    expect(await screen.findByAltText(/QR code/)).toHaveAttribute('src', expect.stringMatching(/^data:image\/png/))

    await user.type(screen.getByLabelText('6-digit code'), '000000')
    await user.click(screen.getByRole('button', { name: 'Verify and turn on' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(/not right/)

    const factorId = (await backend.listTotpFactors())[0].id
    await user.type(screen.getByLabelText('6-digit code'), backend.codeFor(factorId))
    await user.click(screen.getByRole('button', { name: 'Verify and turn on' }))

    expect(await screen.findByRole('heading', { name: 'Save these codes' })).toBeInTheDocument()
    expect(screen.getByRole('list', { name: 'Recovery codes' }).querySelectorAll('li')).toHaveLength(10)
    const cont = screen.getByRole('button', { name: 'Continue' })
    expect(cont).toBeDisabled()
    await user.click(screen.getByLabelText(/I have saved/))
    await user.click(cont)

    expect(await screen.findByText(/Nothing scheduled/i)).toBeInTheDocument()
  })

  it('a returning user is asked for a code, and can switch to a recovery code', async () => {
    const user = userEvent.setup()
    let now = Date.parse('2026-11-29T09:00:00Z')
    const backend = new MemoryAuthBackend({ now: () => now })
    await backend.signUp('paul@example.org', PASSWORD)
    const e = await backend.enrollTotp('Phone')
    await backend.verifyTotp(e.factorId, backend.codeFor(e.factorId))
    await backend.signOut()
    now += 30_000

    app(backend)
    await user.type(await screen.findByLabelText('Email'), 'paul@example.org')
    await user.type(screen.getByLabelText('Password'), PASSWORD)
    await user.click(screen.getAllByRole('button', { name: 'Sign in' }).at(-1)!)

    expect(await screen.findByRole('heading', { name: 'Enter your code' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /Use a recovery code/ }))
    expect(screen.getByRole('heading', { name: 'Use a recovery code' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /Use authenticator code/ }))

    await user.type(screen.getByLabelText('6-digit code'), backend.codeFor(e.factorId))
    await user.click(screen.getByRole('button', { name: 'Verify' }))
    await waitFor(() => expect(screen.getByText(/Nothing scheduled/i)).toBeInTheDocument())
  })

  it('shows a clear message for a wrong password', async () => {
    const user = userEvent.setup()
    app(new MemoryAuthBackend())
    await user.type(await screen.findByLabelText('Email'), 'paul@example.org')
    await user.type(screen.getByLabelText('Password'), 'nope nope 1')
    await user.click(screen.getAllByRole('button', { name: 'Sign in' }).at(-1)!)
    expect(await screen.findByRole('alert')).toHaveTextContent('Email or password is wrong.')
  })
})
