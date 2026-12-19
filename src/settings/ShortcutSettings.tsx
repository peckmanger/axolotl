import { setShortcutsOn, SHORTCUTS, useShortcutsOn } from '../shell/shortcuts'

// Settings → Keyboard shortcuts: the list, and a switch for all of them.

export function ShortcutSettings() {
  const on = useShortcutsOn()
  return (
    <section className="section" aria-labelledby="s-keys">
      <h2 className="h2" id="s-keys">
        Keyboard shortcuts
      </h2>
      <label className="checkline">
        <input type="checkbox" checked={on} onChange={(e) => setShortcutsOn(e.target.checked)} />
        <span>Use keyboard shortcuts</span>
      </label>
      <p className="hint">Kept on this device. Switch them off if one of them clashes with something else you use.</p>
      <div className="table-wrap">
        <table className={`tbl shortcut-table${on ? '' : ' off'}`}>
          <tbody>
            {SHORTCUTS.map((s) => (
              <tr key={s.what}>
                <td className="nowrap">
                  <kbd>{s.keys}</kbd>
                </td>
                <td>{s.what}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  )
}
