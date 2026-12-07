import { NAV } from '../shell/AppShell'
import { NavIcon } from '../shell/NavIcons'
import { arrange, move, PHONE_SLOTS, resetNavPrefs, saveNavPrefs, setOnPhoneBar, setShown, useNavPrefs } from '../shell/navPrefs'

// Settings → Sidebar: which places the sidebar shows, in what order, and which
// four sit on the phone's bottom bar (the rest are under More). Per device.

export function NavSettings() {
  const prefs = useNavPrefs()
  const list = arrange(NAV, prefs)
  const hidden = new Set(prefs?.hidden ?? [])
  const phone = prefs ? prefs.phone : NAV.filter((n) => n.phone).map((n) => n.to)
  const barFull = phone.length >= PHONE_SLOTS
  const shownCount = list.filter((n) => !hidden.has(n.to)).length

  return (
    <section className="section" aria-labelledby="s-nav">
      <h2 className="h2" id="s-nav">
        Sidebar
      </h2>
      <p className="hint">
        Switch places off that you don&rsquo;t use and move the rest into the order you want. On the phone, up to {PHONE_SLOTS} go on the bottom bar and everything else is under More. Kept on this device, so the computer and the phone can differ. A hidden place still opens from links.
      </p>
      <ol className="navprefs" aria-label="Places">
        {list.map((n, i) => {
          const off = hidden.has(n.to)
          const onBar = phone.includes(n.to)
          return (
            <li key={n.to} className={`navpref${off ? ' off' : ''}`}>
              <span className="navpref-icon">
                <NavIcon name={n.icon} />
              </span>
              <label className="navpref-name checkline">
                <input type="checkbox" checked={!off} disabled={!off && shownCount <= 1} onChange={(e) => saveNavPrefs(setShown(NAV, prefs, n.to, e.target.checked))} />
                <span>{n.label}</span>
              </label>
              <button
                type="button"
                className={`navpref-bar${onBar ? ' on' : ''}`}
                aria-pressed={onBar}
                disabled={off || (!onBar && barFull)}
                title={off ? 'Switched off' : !onBar && barFull ? `The phone's bar holds ${PHONE_SLOTS}; take one off first` : onBar ? "On the phone's bar" : "Under More on the phone"}
                onClick={() => saveNavPrefs(setOnPhoneBar(NAV, prefs, n.to, !onBar))}
              >
                {onBar ? 'Phone bar' : 'Under More'}
              </button>
              <span className="navpref-move">
                <button type="button" className="btn sm" aria-label={`Move ${n.label} up`} disabled={i === 0} onClick={() => saveNavPrefs(move(NAV, prefs, n.to, -1))}>
                  ↑
                </button>
                <button type="button" className="btn sm" aria-label={`Move ${n.label} down`} disabled={i === list.length - 1} onClick={() => saveNavPrefs(move(NAV, prefs, n.to, 1))}>
                  ↓
                </button>
              </span>
            </li>
          )
        })}
      </ol>
      <p className="hint">
        Phone bar: {phone.length} of {PHONE_SLOTS}. Settings is always there, at the bottom of the sidebar and under More.
      </p>
      {prefs && (
        <div className="actions">
          <button className="btn" onClick={resetNavPrefs}>
            Back to the standard layout
          </button>
        </div>
      )}
    </section>
  )
}
