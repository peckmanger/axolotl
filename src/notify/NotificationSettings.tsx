import { restoreAlerts, useClearedAlerts } from '../lib/clearedAlerts'
import { useEffect, useState } from 'react'
import { PLATFORM } from '../lib/platform'
import { currentSubscription, deviceName, disablePush, enablePush, loadPrefs, permission, pushSupport, refreshDevice, savePrefs, setDeviceName, deviceId, type NotifyPrefs } from './device'
import { usePush } from './PushContext'
import { askNotifications } from '../runs/alarm'

// Settings → Notifications. Everything here belongs to this device only:
// the phone and the computer each choose what they want.

const KINDS: { key: 'timers' | 'todos' | 'cultures' | 'overnight'; label: string; hint: string }[] = [
  { key: 'timers', label: 'Timer endings', hint: 'The moment a run timer reaches zero, even with Axolotl closed.' },
  { key: 'todos', label: 'To-dos due', hint: 'In the morning summary: what is due today and what is overdue.' },
  { key: 'cultures', label: 'Cultures due', hint: 'In the morning summary: blood or medium due, and blood or medium about to expire.' },
  { key: 'overnight', label: 'Run left open', hint: 'An evening check for runs that are still open, so nothing is left running by mistake.' },
]

function blockedHelp(): string {
  switch (PLATFORM.os) {
    case 'ios':
      return 'On the iPhone: Settings → Notifications → Axolotl → Allow Notifications.'
    case 'windows':
      return 'Click the icon left of the address (or ⋯ → App info in the installed app) → Notifications → Allow. Also check Windows Settings → System → Notifications → Chrome or Edge, and that Do not disturb is off.'
    case 'mac':
      return 'Click the icon left of the address (or the ⋯ menu → App info in the installed app) → Notifications → Allow. Also check System Settings → Notifications → Google Chrome (or Microsoft Edge).'
    default:
      return 'Allow notifications for this site in the browser’s site settings.'
  }
}

export function NotificationSettings() {
  const api = usePush()
  const [prefs, setPrefs] = useState<NotifyPrefs>(loadPrefs)
  const [name, setName] = useState(deviceName)
  const [on, setOn] = useState<boolean | null>(null)
  const [perm, setPerm] = useState(permission)
  const [serverReady, setServerReady] = useState<boolean | null>(null)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null)
  const support = pushSupport()

  useEffect(() => {
    void currentSubscription().then((s) => setOn(!!s))
    void api.publicKey().then((k) => setServerReady(!!k))
  }, [api])

  const act = (fn: () => Promise<string | void>) => async () => {
    setBusy(true)
    setMessage(null)
    try {
      const text = await fn()
      if (text) setMessage({ ok: true, text })
    } catch (e) {
      setMessage({ ok: false, text: e instanceof Error ? e.message : String(e) })
    } finally {
      setBusy(false)
      setPerm(permission())
      setOn(!!(await currentSubscription()))
    }
  }

  const change = (next: NotifyPrefs) => {
    setPrefs(next)
    savePrefs(next)
    if (on) void refreshDevice(api, next).catch(() => undefined)
  }

  return (
    <section className="section" aria-labelledby="s-notify">
      <h2 className="h2" id="s-notify">
        Notifications
      </h2>
      <dl className="kv">
        <dt>This device</dt>
        <dd>
          <input
            className="input"
            aria-label="Device name"
            value={name}
            maxLength={80}
            onChange={(e) => setName(e.target.value)}
            onBlur={() => {
              setDeviceName(name)
              if (on) void refreshDevice(api, prefs).catch(() => undefined)
            }}
          />
        </dd>
        <dt>Push</dt>
        <dd>
          {on ? <span className="tag ok">On</span> : <span className="tag warn">Off</span>}{' '}
          {on ? 'Notifications arrive even when Axolotl is closed.' : 'Alerts only sound while Axolotl is open.'}
        </dd>
        {serverReady === false && (
          <>
            <dt>Server</dt>
            <dd>The push function is not set up yet, so timers ring only while Axolotl is open. Setting up the server, below, is the whole of it.</dd>
          </>
        )}
      </dl>

      {!support.ok && support.reason === 'ios-not-installed' && (
        <p className="notice">
          On the iPhone, notifications only work for Axolotl added to the Home Screen: in Safari tap Share → Add to Home Screen, then open Axolotl from that icon and come back here.
          Needs iOS 16.4 or later.
        </p>
      )}
      {!support.ok && support.reason === 'unsupported' && <p className="notice">This browser cannot receive push notifications. Use Chrome or Edge on a computer, or the Home Screen app on the iPhone.</p>}
      {perm === 'denied' && <p className="notice">Notifications are blocked for Axolotl. {blockedHelp()}</p>}

      <ClearedAlerts />

      <div className="field">
        <label id="l-notify-kinds">Send to this device</label>
        <div className="notify-kinds" role="group" aria-labelledby="l-notify-kinds">
          {KINDS.map((k) => (
            <label key={k.key} className="notify-kind">
              <input type="checkbox" checked={prefs[k.key]} onChange={(e) => change({ ...prefs, [k.key]: e.target.checked })} />
              <span>
                <b>{k.label}</b>
                <small>{k.hint}</small>
              </span>
            </label>
          ))}
        </div>
      </div>
      <div className="row-fields">
        <div className="field">
          <label htmlFor="n-morning">Morning summary at</label>
          <input id="n-morning" className="input" type="time" value={prefs.morningAt} disabled={!prefs.todos && !prefs.cultures} onChange={(e) => e.target.value && change({ ...prefs, morningAt: e.target.value })} />
        </div>
        <div className="field">
          <label htmlFor="n-evening">Open-run check at</label>
          <input id="n-evening" className="input" type="time" value={prefs.eveningAt} disabled={!prefs.overnight} onChange={(e) => e.target.value && change({ ...prefs, eveningAt: e.target.value })} />
        </div>
      </div>
      <p className="hint">Times are this device’s local time. Summaries go out within 15 minutes of the time you pick, and only when there is something to say.</p>

      {message && (
        <p className={message.ok ? 'notice' : 'error'} role={message.ok ? 'status' : 'alert'}>
          {message.text}
        </p>
      )}
      <div className="actions">
        {!on ? (
          <button
            className="btn primary"
            disabled={busy || !support.ok}
            onClick={act(async () => {
              await enablePush(api, prefs)
              return 'Push is on for this device. Send a test to check it arrives.'
            })}
          >
            Turn on notifications
          </button>
        ) : (
          <>
            <button
              className="btn primary"
              disabled={busy}
              onClick={act(async () => {
                const r = await api.test(deviceId())
                if (!r.ok) throw new Error(r.error ?? 'The test did not go through.')
                return 'Sent. It should arrive within a few seconds.'
              })}
            >
              Send a test
            </button>
            <button className="btn" disabled={busy} onClick={act(async () => void (await disablePush(api, prefs)))}>
              Turn off on this device
            </button>
          </>
        )}
        {!on && perm === 'default' && (
          <button className="btn" disabled={busy} onClick={act(async () => void (await askNotifications()))}>
            Only while open
          </button>
        )}
      </div>
      <p className="hint">
        What a web app can and cannot do: a notification when a timer ends, a badge on the icon, and the live countdown whenever Axolotl is open. A counting-down timer on the
        lock screen (an iPhone Live Activity) needs a native app, which Axolotl is not.
      </p>
    </section>
  )
}

/** The lines you cleared from "Needs you" with a right-click, and the way back. */
function ClearedAlerts() {
  const cleared = useClearedAlerts()
  return (
    <div className="field">
      <label>Needs you, in the sidebar</label>
      <p className="hint">
        A line goes by itself once the thing is done. Right-click one and choose Clear to take it away sooner; it comes back only when something new joins it.
      </p>
      {cleared.size > 0 && (
        <div className="actions">
          <button className="btn sm" onClick={restoreAlerts}>
            Show cleared ones again
          </button>
        </div>
      )}
    </div>
  )
}
