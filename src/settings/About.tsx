import { useEffect, useState } from 'react'
import { COMPUTER } from '../lib/platform'
import { applyUpdate, onUpdate } from '../lib/update'
import { useStorage } from '../storage/StorageProvider'

// About (V2.25.0): which version of Axolotl this is.
//
// The build line was only on the sign-in screen and at the bottom of
// Security, which is not where you look for it. A bug report starts with the
// version, so it gets a part of Settings of its own, with the way to take an
// update that is waiting.

/** "V2.25.0 · 1a2b3c4 · 2026-12-22 14:30 UTC" as the build was stamped. */
const BUILD = (import.meta.env.VITE_BUILD as string | undefined) ?? 'dev'

/** The release on its own: what a bug report names. */
export const appVersion = (): string => {
  const first = BUILD.split('·')[0].trim()
  return /^V\d/.test(first) ? first : 'dev build'
}

export function About() {
  const { storage, folder } = useStorage()
  const [ready, setReady] = useState(false)
  useEffect(() => onUpdate(setReady), [])
  const parts = BUILD.split('·').map((p) => p.trim())

  return (
    <section className="section" aria-labelledby="s-about">
      <h2 className="h2" id="s-about">
        About Axolotl
      </h2>
      <dl className="kv">
        <dt>Version</dt>
        <dd className="num strong">{appVersion()}</dd>
        {parts.length > 1 && (
          <>
            <dt>Build</dt>
            <dd className="mono">{parts.slice(1).join(' · ')}</dd>
          </>
        )}
        <dt>This device</dt>
        <dd>
          {storage.role === 'master' ? `${COMPUTER} · authoring` : 'Phone · running'}
          {storage.role === 'master' && folder.state !== 'ready' ? ' · no folder chosen yet' : ''}
        </dd>
      </dl>
      {ready ? (
        <div className="banner" role="status">
          <span>A new version has been downloaded.</span>
          <button className="btn primary" onClick={applyUpdate}>
            Reload
          </button>
        </div>
      ) : (
        <p className="hint">
          Updates arrive by themselves and wait for a Reload, so nothing interrupts a run. Reload now to check for one.
        </p>
      )}
      <div className="actions">
        <button className="btn" onClick={() => applyUpdate()}>
          Reload
        </button>
      </div>
    </section>
  )
}
