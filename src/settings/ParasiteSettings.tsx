import { useState } from 'react'
import { DEFAULT_LINES, newLine, newStage, stageWindows, stagesHours, type ParasiteLine, type ParasiteStage } from '../domain/parasiteStages'
import { saveParasiteLines, useParasiteLines } from '../lib/parasiteStore'
import { useAction } from '../lib/useAction'
import { useCanWrite, useStorage } from '../storage/StorageProvider'

// Settings → Parasite lines (V2.28.0): the cycle length and the stages per
// line. The app predicts a culture's stage from these, so they are shown with
// the window each stage occupies in the cycle, which is what the prediction
// actually uses.

const hours = (n: number) => `${Math.round(n * 10) / 10} h`

export function ParasiteSettings() {
  const lines = useParasiteLines()
  const { storage } = useStorage()
  const { canWrite, reason } = useCanWrite('user_settings')
  const { busy, error, run } = useAction()
  const [draft, setDraft] = useState<ParasiteLine[] | null>(null)
  const shown = draft ?? lines
  const dirty = draft !== null && JSON.stringify(draft) !== JSON.stringify(lines)

  const edit = (id: string, patch: Partial<ParasiteLine>) => setDraft(shown.map((l) => (l.id === id ? { ...l, ...patch } : l)))
  const editStage = (lineId: string, stageId: string, patch: Partial<ParasiteStage>) =>
    edit(lineId, { stages: (shown.find((l) => l.id === lineId)?.stages ?? []).map((s) => (s.id === stageId ? { ...s, ...patch } : s)) })
  const save = () =>
    run(async () => {
      await saveParasiteLines(storage, shown)
      setDraft(null)
    })

  return (
    <section className="section" aria-labelledby="s-parasite">
      <h2 className="h2" id="s-parasite">
        Parasite lines
      </h2>
      <p className="hint">
        A culture belongs to a line, and the line says how long a cycle takes and which stages it passes through. From the stage you last wrote down against a
        count, the app says which stage the culture is in now and when the next one starts — an estimate, shown as one, and only while the reading is fresh.
      </p>
      {!canWrite && <p className="hint">{reason}</p>}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {shown.map((line) => {
        const windows = stageWindows(line)
        const total = stagesHours(line)
        return (
          <div className="card" key={line.id}>
            <div className="grid-two">
              <div className="field">
                <label htmlFor={`pl-${line.id}-name`}>Line</label>
                <input id={`pl-${line.id}-name`} className="input sm" value={line.name} onChange={(e) => edit(line.id, { name: e.target.value })} />
              </div>
              <div className="field">
                <label htmlFor={`pl-${line.id}-cycle`}>Replication time</label>
                <div className="with-unit">
                  <input
                    id={`pl-${line.id}-cycle`}
                    className="input sm num"
                    type="number"
                    min={1}
                    step="any"
                    value={line.cycleHours}
                    onChange={(e) => edit(line.id, { cycleHours: Number(e.target.value) || 0 })}
                  />
                  <span className="unit-label keepcase">h</span>
                </div>
              </div>
            </div>
            <div className="table-wrap">
              <table className="tbl rows">
                <thead>
                  <tr>
                    <th>Stage</th>
                    <th className="num">Lasts</th>
                    <th className="num">In the cycle</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {line.stages.map((s) => {
                    const w = windows.find((x) => x.stage.id === s.id)
                    return (
                      <tr key={s.id}>
                        <td>
                          <input
                            className="input sm"
                            aria-label={`Name of stage ${s.name}`}
                            value={s.name}
                            onChange={(e) => editStage(line.id, s.id, { name: e.target.value })}
                          />
                        </td>
                        <td className="num">
                          <div className="with-unit">
                            <input
                              className="input sm num"
                              type="number"
                              min={0}
                              step="any"
                              aria-label={`Hours of stage ${s.name}`}
                              value={s.hours}
                              onChange={(e) => editStage(line.id, s.id, { hours: Number(e.target.value) || 0 })}
                            />
                            <span className="unit-label keepcase">h</span>
                          </div>
                        </td>
                        <td className="num muted">{w ? `${hours(w.from)} – ${hours(w.to)}` : '—'}</td>
                        <td>
                          <button className="linkbtn" type="button" onClick={() => edit(line.id, { stages: line.stages.filter((x) => x.id !== s.id) })}>
                            Remove
                          </button>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
            <div className="actions tight">
              <button className="btn sm" type="button" onClick={() => edit(line.id, { stages: [...line.stages, newStage()] })}>
                Add stage
              </button>
              <button className="linkbtn" type="button" onClick={() => setDraft(shown.filter((l) => l.id !== line.id))}>
                Remove line
              </button>
            </div>
            {total !== line.cycleHours && (
              <p className="hint">
                The stages come to {hours(total)} against a {hours(line.cycleHours)} cycle.{' '}
                {total > line.cycleHours
                  ? 'They are squeezed in proportion to fit, so the cycle length wins.'
                  : 'The last stage is stretched to the end of the cycle.'}
              </p>
            )}
          </div>
        )
      })}
      <div className="actions">
        <button className="btn sm" type="button" onClick={() => setDraft([...shown, newLine()])}>
          Add a line
        </button>
        <button className="btn primary" type="button" disabled={!canWrite || !dirty || busy} onClick={() => void save()}>
          {busy ? 'Saving…' : 'Save lines'}
        </button>
        {dirty && (
          <button className="btn" type="button" onClick={() => setDraft(null)}>
            Undo
          </button>
        )}
        <button className="btn" type="button" disabled={!canWrite || busy} onClick={() => setDraft(DEFAULT_LINES.map((l) => ({ ...l, stages: l.stages.map((s) => ({ ...s })) })))}>
          Blood stages preset
        </button>
      </div>
      <p className="hint">
        The preset is the usual split of a 48 h <em>P. falciparum</em> cycle: ring 22 h, early trophozoite 8 h, late trophozoite 8 h, schizont 10 h. Correct
        them to your own line — every line drifts from the book.
      </p>
    </section>
  )
}
