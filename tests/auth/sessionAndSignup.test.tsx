import { render, screen } from '@testing-library/react'
import { AuthProvider, useAuth } from '../../src/auth/AuthProvider'
import { SignInScreen } from '../../src/auth/AuthScreens'
import { AuthError, type AuthBackend } from '../../src/auth/backend'
import { MemoryAuthBackend } from '../../src/auth/memoryBackend'

function Status() {
  const { state } = useAuth()
  return <p>{state ? state.status : 'loading'}</p>
}

/** A backend that can't reach the server, like opening the app offline. */
function offline(): AuthBackend {
  const b = new MemoryAuthBackend()
  return Object.assign(Object.create(b), {
    getSession: async () => {
      throw new AuthError('network', 'Failed to fetch')
    },
    onChange: () => () => undefined,
  })
}

const READY = { status: 'ready', session: { userId: 'u1', email: 'paul@example.org', aal: 'aal2' } }

describe('staying signed in', () => {
  afterEach(() => localStorage.clear())

  it('opening the app offline keeps you signed in if you were signed in before', async () => {
    localStorage.setItem('axolotl:last-signed-in', JSON.stringify(READY))
    render(
      <AuthProvider backend={offline()}>
        <Status />
      </AuthProvider>,
    )
    expect(await screen.findByText('ready')).toBeInTheDocument()
  })

  it('offline without an earlier sign-in shows the sign-in screen', async () => {
    render(
      <AuthProvider backend={offline()}>
        <Status />
      </AuthProvider>,
    )
    expect(await screen.findByText('signed_out')).toBeInTheDocument()
  })
})

describe('sign-up switched off', () => {
  it('only offers sign in', async () => {
    render(
      <AuthProvider backend={new MemoryAuthBackend()}>
        <SignInScreen allowSignUp={false} />
      </AuthProvider>,
    )
    expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Create account' })).toBeNull()
  })
})

describe('why am I signing in again?', () => {
  afterEach(() => localStorage.clear())
  it('notes an unexpected sign-out, but not a deliberate one', async () => {
    const { noteState, forgetSignIn, signInReason } = await import('../../src/lib/authMemory')
    noteState(READY as never)
    noteState({ status: 'signed_out' })
    expect(signInReason()).toMatch(/no saved sign-in/)
    noteState(READY as never)
    expect(signInReason()).toBeNull()
    forgetSignIn()
    noteState({ status: 'signed_out' })
    expect(signInReason()).toBeNull()
  })
})
