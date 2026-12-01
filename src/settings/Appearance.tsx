import { NUMBER_FORMATS, setNumberFormat, useNumberFormat } from '../lib/numbers'
import { setTheme, useTheme, type Theme } from '../lib/theme'

const THEMES: { id: Theme; label: string }[] = [
  { id: 'system', label: 'Follow the Mac' },
  { id: 'light', label: 'Light' },
  { id: 'dark', label: 'Dark' },
]

/** How this device looks and how it writes numbers. Both are per-device. */
export function Appearance() {
  const t = useTheme()
  const f = useNumberFormat()
  return (
    <section className="section" aria-labelledby="s-look">
      <h2 className="h2" id="s-look">
        Appearance
      </h2>
      <div className="field">
        <label id="l-theme">Theme</label>
        <div className="choices" role="group" aria-labelledby="l-theme">
          {THEMES.map((x) => (
            <button key={x.id} type="button" aria-pressed={t === x.id} onClick={() => setTheme(x.id)}>
              {x.label}
            </button>
          ))}
        </div>
        <p className="hint">Dark follows the system setting unless you pin one here. Kept on this device.</p>
      </div>
      <div className="field">
        <label id="l-numbers">Numbers</label>
        <div className="choices" role="group" aria-labelledby="l-numbers">
          {NUMBER_FORMATS.map((x) => (
            <button key={x.id} type="button" aria-pressed={f === x.id} onClick={() => setNumberFormat(x.id)}>
              {x.example}
            </button>
          ))}
        </div>
        <p className="hint">Used wherever the app prints a number, and for reading what you type into a calculator.</p>
      </div>
    </section>
  )
}
