import { usePlaces } from '../shell/AppShell'
import { NavIcon } from '../shell/NavIcons'
import { useEffect, useState } from 'react'
import { arrange, inSidebar, move, PHONE_SLOTS, SIDEBAR_PLACES, resetNavPrefs, saveNavPrefs, setInSidebar, setOnPhoneBar, setShown, useNavPrefs } from '../shell/navPrefs'

// Settings → Sidebar: which places show, in what order, and where. On the
// computer: which are listed in the sidebar and which sit under its More. On
// the phone: which four go on the bottom bar (the rest are under More). Each
// device only offers its own layout. Per device.

/** Same width the shell switches to the phone layout at. */
const PHONE_QUERY = '(max-width: 899px)'
function usePhoneLayout() {
  const get = () => typeof window !== 'undefined' && !!window.matchMedia?.(PHONE_QUERY).matches
  const [phone, setPhone] = useState(get)
  useEffect(() => {
    const mq = window.matchMedia?.(PHONE_QUERY)
    if (!mq) return
    const on = () => setPhone(mq.matches)
    mq.addEventListener?.('change', on)
    return () => mq.removeEventListener?.('change', on)
  }, [])
  return phone
}

export function NavSettings() {
  const NAV = usePlaces()
  const prefs = useNavPrefs()
  const onPhone = usePhoneLayout()
  const list = arrange(NAV, prefs)
  const hidden = new Set(prefs?.hidden ?? [])
  const phone = prefs ? prefs.phone : NAV.filter((n) => n.phone).map((n) => n.to)
  const barFull = phone.length >= PHONE_SLOTS
  const inSide = list.filter((n) => !hidden.has(n.to) && inSidebar(prefs, n.to)).length
  const sideFull = inSide >= SIDEBAR_PLACES

  return (
    <section className="section" aria-labelledby="s-nav">
      <h2 className="h2" id="s-nav">
        Sidebar
      </h2>
      <p className="hint">
        Switch places off that you don&rsquo;t use and move the rest into the order you want.{' '}
        {onPhone
          ? `Up to ${PHONE_SLOTS} go on the bottom bar; everything else is under More.`
          : `The sidebar lists ${SIDEBAR_PLACES}; the rest open from More at the end of the list. Point at More to see them.`}{' '}
        Kept on this device, so the computer and the phone can differ. A switched-off place still opens from links.
      </p>
      <ol className="navprefs" aria-label="Places">
        {list.map((n, i) => {
          const off = hidden.has(n.to)
          const onBar = phone.includes(n.to)
          const listed = inSidebar(prefs, n.to)
          return (
            <li key={n.to} className={`navpref${off ? ' off' : ''}`}>
              <span className="navpref-icon">
                <NavIcon name={n.icon} />
              </span>
              <label className="navpref-name checkline">
                <input type="checkbox" checked={!off} onChange={(e) => saveNavPrefs(setShown(NAV, prefs, n.to, e.target.checked))} />
                <span>{n.label}</span>
              </label>
              {onPhone ? (
                <button
                  type="button"
                  className={`navpref-bar${onBar ? ' on' : ''}`}
                  aria-pressed={onBar}
                  disabled={off || (!onBar && barFull)}
                  title={off ? 'Switched off' : !onBar && barFull ? `The phone's bar holds ${PHONE_SLOTS}; take one off first` : onBar ? "On the phone's bar" : 'Under More on the phone'}
                  onClick={() => saveNavPrefs(setOnPhoneBar(NAV, prefs, n.to, !onBar))}
                >
                  {onBar ? 'Phone bar' : 'Under More'}
                </button>
              ) : (
                <button
                  type="button"
                  className={`navpref-bar${listed ? ' on' : ''}`}
                  aria-pressed={listed}
                  aria-label={`${n.label}: ${listed ? 'in the sidebar' : 'under More'}`}
                  disabled={off || (!listed && sideFull)}
                  title={off ? 'Switched off' : listed ? 'Listed in the sidebar. Click to move it under More.' : sideFull ? `The sidebar holds ${SIDEBAR_PLACES}; move one under More first` : 'Under More. Click to list it in the sidebar.'}
                  onClick={() => saveNavPrefs(setInSidebar(NAV, prefs, n.to, !listed))}
                >
                  {listed ? 'Sidebar' : 'Under More'}
                </button>
              )}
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
        {onPhone ? `Phone bar: ${phone.length} of ${PHONE_SLOTS}. ` : `Sidebar: ${inSide} of ${SIDEBAR_PLACES}. `}
        Settings is always there, at the bottom of the sidebar and under More.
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
