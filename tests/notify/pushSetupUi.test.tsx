import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { PushProvider } from '../../src/notify/PushContext'
import { PushServerSetup } from '../../src/notify/PushServerSetup'
import type { PushApi } from '../../src/notify/pushApi'
import { fromB64url, vapidAuthorization } from '../../supabase/functions/_shared/webpush.ts'

// Setting the server up without a Terminal: the keys are made here, in the
// browser, and shown once for pasting into Supabase.

const api = (publicKey: string | null): PushApi => ({
  publicKey: async () => publicKey,
  saveDevice: async () => undefined,
  test: async () => ({ ok: true }),
  saveJobs: async () => undefined,
})

const panel = (publicKey: string | null = null) =>
  render(
    <PushProvider api={api(publicKey)}>
      <PushServerSetup repo="peckmanger/axolotl" />
    </PushProvider>,
  )

const valueOf = (name: string) => (screen.getByLabelText(name) as HTMLInputElement).value

describe('making the keys in the browser', () => {
  it('makes a pair the push services will accept, and shows both to paste', async () => {
    const user = userEvent.setup()
    panel()
    await user.click(screen.getByRole('button', { name: 'Make the keys' }))

    const publicKey = await waitFor(() => {
      const v = valueOf('VAPID_PUBLIC_KEY')
      expect(v).not.toBe('')
      return v
    })
    const privateKey = valueOf('VAPID_PRIVATE_KEY')
    // The public key is an uncompressed P-256 point, which is what a browser
    // is handed when it subscribes; the private one is the 32-byte scalar.
    expect(fromB64url(publicKey)).toHaveLength(65)
    expect(fromB64url(publicKey)[0]).toBe(4)
    expect(fromB64url(privateKey)).toHaveLength(32)
    expect(publicKey).toMatch(/^[A-Za-z0-9_-]+$/)

    // And they work: the server can sign a request with them.
    const auth = await vapidAuthorization('https://web.push.apple.com/abc', { publicKey, privateKey, subject: 'mailto:paul@example.org' })
    expect(auth).toMatch(/^vapid t=[\w-]+\.[\w-]+\.[\w-]+, k=/)
  })

  it('says the keys are kept nowhere, and where the private one goes', async () => {
    const user = userEvent.setup()
    panel()
    await user.click(screen.getByRole('button', { name: 'Make the keys' }))
    expect(await screen.findByRole('status')).toHaveTextContent(/not saved anywhere/)
    expect(screen.getByText(/stays in Supabase/)).toBeInTheDocument()
  })

  it('points at this copy’s own GitHub workflow and at the Supabase secrets', async () => {
    panel()
    const steps = screen.getByRole('list')
    expect(within(steps).getByRole('link', { name: /Actions/ })).toHaveAttribute(
      'href',
      'https://github.com/peckmanger/axolotl/actions/workflows/deploy-push-function.yml',
    )
    expect(within(steps).getByRole('link', { name: /Secrets/ })).toHaveAttribute('href', expect.stringContaining('functions/secrets') as unknown as string)
  })

  it('folds itself away once the server answers with its key', async () => {
    panel('BJmockpublickey')
    expect(await screen.findByText(/the push function has its keys/)).toBeInTheDocument()
    expect(screen.queryByRole('heading', { level: 2, name: 'Setting up the server' })).toBeNull()
  })
})
