import { useEffect, useState } from 'react'
import { generateVapidKeys } from '../../supabase/functions/_shared/webpush.ts'
import { usePush } from './PushContext'

// Settings → Notifications → setting up the server, once.
//
// The push function needs a pair of keys ("VAPID") that prove a notification
// came from your Axolotl and nobody else's. They are made here, in the
// browser, by the same five lines of WebCrypto the server uses: the pair
// never passes through anybody's machine but your own, and the private one
// goes straight into Supabase's secrets, which is the only place it belongs.
//
// Nothing here is stored. Close the page and the keys are gone, which is why
// the panel says to paste them before leaving.

const SECRETS_URL = 'https://supabase.com/dashboard/project/_/functions/secrets'
const TOKENS_URL = 'https://supabase.com/dashboard/account/tokens'

/** The repository this copy of Axolotl was published from, for a link to its Actions tab. */
function repoFromLocation(): string | undefined {
  const owner = /^([a-z0-9-]+)\.github\.io$/i.exec(location.hostname)?.[1]
  const name = location.pathname.split('/').filter(Boolean)[0]
  return owner && name ? `${owner}/${name}` : undefined
}

function Secret({ name, value, onChange, hint }: { name: string; value: string; onChange?: (v: string) => void; hint?: React.ReactNode }) {
  const [copied, setCopied] = useState(false)
  return (
    <div className="field">
      <label htmlFor={`k-${name}`}>{name}</label>
      <div className="setup-key">
        <input
          id={`k-${name}`}
          className="input mono"
          readOnly={!onChange}
          value={value}
          onChange={(e) => onChange?.(e.target.value)}
          onFocus={(e) => !onChange && e.currentTarget.select()}
        />
        <button
          type="button"
          className="btn"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(value)
              setCopied(true)
              setTimeout(() => setCopied(false), 2000)
            } catch {
              // No clipboard (an old browser, or the page is not trusted):
              // the value is on screen and selected on a click.
            }
          }}
        >
          {copied ? 'Copied' : 'Copy'}
        </button>
      </div>
      {hint}
    </div>
  )
}

export function PushServerSetup({ repo = repoFromLocation() }: { repo?: string } = {}) {
  const api = usePush()
  const [keys, setKeys] = useState<{ publicKey: string; privateKey: string } | null>(null)
  const [subject, setSubject] = useState('mailto:')
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState<boolean | null>(null)
  const actions = repo ? `https://github.com/${repo}/actions/workflows/deploy-push-function.yml` : 'https://github.com'

  // Once the function answers with its public key, the server is set up, and
  // this whole panel is out of the way until it is wanted again.
  useEffect(() => {
    void api.publicKey().then((k) => setDone(!!k))
  }, [api])

  const body = (
    <>
      <p className="hint">
        Once, for all your devices. It is three things in two browser tabs, and nothing to install or type on this computer. The whole of it is also written out in SETUP.md,
        Part 15.
      </p>

      <ol className="setup-steps">
        <li>
          <b>Make the keys</b>, below, and paste the three secrets into Supabase: <a href={SECRETS_URL} target="_blank" rel="noreferrer">Edge Functions → Secrets</a>.
        </li>
        <li>
          <b>Deploy the server functions</b> from GitHub: <a href={actions} target="_blank" rel="noreferrer">Actions → Deploy the server functions</a> → <b>Run workflow</b>. It needs
          two repository secrets first, <code>SUPABASE_ACCESS_TOKEN</code> (from <a href={TOKENS_URL} target="_blank" rel="noreferrer">your Supabase account tokens</a>) and{' '}
          <code>SUPABASE_PROJECT_REF</code>.
        </li>
        <li>
          <b>Start the scheduler</b> in the SQL editor: run the two migrations, then <code>select public.axolotl_push_setup('https://&lt;project-ref&gt;.supabase.co');</code>
        </li>
      </ol>

      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}

      {!keys ? (
        <div className="actions">
          <button
            className="btn primary"
            onClick={async () => {
              setError(null)
              try {
                setKeys(await generateVapidKeys())
              } catch (e) {
                setError(e instanceof Error ? e.message : String(e))
              }
            }}
          >
            Make the keys
          </button>
        </div>
      ) : (
        <>
          <p className="notice" role="status">
            Paste all three into Supabase now. They are not saved anywhere: leave this page and they are gone, and new keys mean every device has to turn notifications on
            again.
          </p>
          <Secret name="VAPID_PUBLIC_KEY" value={keys.publicKey} />
          <Secret name="VAPID_PRIVATE_KEY" value={keys.privateKey} />
          <Secret
            name="VAPID_SUBJECT"
            value={subject}
            onChange={setSubject}
            hint={
              <p className="hint">
                Your own email address, after <code>mailto:</code>. The push services want a way to reach whoever is sending; they do not write to it.
              </p>
            }
          />
          <p className="hint">
            The private key is the one that matters: it stays in Supabase&rsquo;s secrets and nowhere else. Anyone who has it can send notifications to your devices.
          </p>
        </>
      )}
    </>
  )

  if (done !== true)
    return (
      <section className="section" aria-labelledby="s-push-setup">
        <h2 className="h2" id="s-push-setup">
          Setting up the server
        </h2>
        {body}
      </section>
    )
  return (
    <details className="section">
      <summary className="h2">Setting up the server</summary>
      <p className="hint">Done: the push function has its keys and is answering. Only come back here to make new keys, which means turning notifications on again on every device.</p>
      {body}
    </details>
  )
}
