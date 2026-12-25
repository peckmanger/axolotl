import { useState } from 'react'
import { isHere, showCage, showMouse, type Mouse } from '../domain/mice'
import type { MiceModule } from '../domain/modules'
import { useOpenTab } from '../shell/tabs'
import { useMouseHouse } from './useMice'

// The Mice element (V2.M2.0): which animals a protocol works on, their study
// groups, and what they are given.
//
// The element names mice from the Mouse House rather than holding animals of
// its own, so a protocol run twice is run on whichever mice are chosen for
// that study, and every page that knows about a mouse keeps knowing.

const groupOf = (m: MiceModule, mouseId: string) => m.groups.find((g) => g.mouseIds.includes(mouseId))

export function MiceEditor({ m, onChange }: { m: MiceModule; onChange: (m: MiceModule) => void }) {
  const { cages, mice } = useMouseHouse()
  const openTab = useOpenTab()
  const [pick, setPick] = useState('')
  const [groupName, setGroupName] = useState('')
  const set = (patch: Partial<MiceModule>) => onChange({ ...m, ...patch })
  const here = mice.filter(isHere)
  const chosen = m.mouseIds.map((id) => here.find((x) => x.id === id)).filter((x): x is Mouse => !!x)
  const offer = here.filter((x) => !m.mouseIds.includes(x.id)).sort((a, b) => a.number - b.number)
  const cageOf = (x: Mouse) => cages.find((c) => c.id === x.cage_id)

  const add = (id: string) => id && set({ mouseIds: [...m.mouseIds, id] })
  const drop = (id: string) =>
    set({ mouseIds: m.mouseIds.filter((x) => x !== id), groups: m.groups.map((g) => ({ ...g, mouseIds: g.mouseIds.filter((x) => x !== id) })) })
  const putInGroup = (mouseId: string, groupId: string) =>
    set({ groups: m.groups.map((g) => ({ ...g, mouseIds: g.id === groupId ? [...g.mouseIds, mouseId] : g.mouseIds.filter((x) => x !== mouseId) })) })

  return (
    <div className="stack-s">
      <div className="field">
        <label htmlFor={`${m.id}-add`}>Mice</label>
        <div className="actions tight">
          <select
            id={`${m.id}-add`}
            className="input sm grow"
            value={pick}
            onChange={(e) => {
              add(e.target.value)
              setPick('')
            }}
          >
            <option value="">{offer.length ? 'Add a mouse…' : 'No more mice in the colony'}</option>
            {offer.map((x) => (
              <option key={x.id} value={x.id}>
                {showMouse(x.number)}
                {x.lab_no ? ` · ${x.lab_no}` : ''}
                {cageOf(x) ? ` · ${showCage(cageOf(x)!.number)}` : ''}
              </option>
            ))}
          </select>
        </div>
        {!here.length && (
          <p className="hint">
            The colony is empty.{' '}
            <button className="linkbtn" type="button" onClick={() => openTab('/mice', 'Mouse House')}>
              Add mice
            </button>{' '}
            and they will be offered here.
          </p>
        )}
      </div>
      {chosen.length > 0 && (
        <ul className="plain stack-s">
          {chosen.map((x) => (
            <li className="row" key={x.id}>
              <span className="strong grow">
                {showMouse(x.number)}
                {x.lab_no ? <span className="muted"> · {x.lab_no}</span> : null}
              </span>
              {m.groups.length > 0 && (
                <select
                  className="input sm"
                  aria-label={`Study group for ${showMouse(x.number)}`}
                  value={groupOf(m, x.id)?.id ?? ''}
                  onChange={(e) => putInGroup(x.id, e.target.value)}
                >
                  <option value="">No group</option>
                  {m.groups.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.name}
                    </option>
                  ))}
                </select>
              )}
              <button className="iconbtn sm" type="button" aria-label={`Take ${showMouse(x.number)} out`} onClick={() => drop(x.id)}>
                ×
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="field">
        <label htmlFor={`${m.id}-group`}>Study groups</label>
        <div className="actions tight">
          <input
            id={`${m.id}-group`}
            className="input sm grow"
            value={groupName}
            onChange={(e) => setGroupName(e.target.value)}
            placeholder="Treated, control…"
          />
          <button
            className="btn sm"
            type="button"
            disabled={!groupName.trim()}
            onClick={() => {
              set({ groups: [...m.groups, { id: crypto.randomUUID(), name: groupName.trim(), mouseIds: [] }] })
              setGroupName('')
            }}
          >
            Add group
          </button>
        </div>
        {m.groups.length > 0 && (
          <ul className="plain">
            {m.groups.map((g) => (
              <li className="row" key={g.id}>
                <span className="grow">
                  {g.name} <span className="muted">· {g.mouseIds.length} mice</span>
                </span>
                <button
                  className="iconbtn sm"
                  type="button"
                  aria-label={`Remove the group ${g.name}`}
                  onClick={() => set({ groups: m.groups.filter((x) => x.id !== g.id) })}
                >
                  ×
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
      <div className="field">
        <label htmlFor={`${m.id}-parasite`}>Infecting parasite</label>
        <input id={`${m.id}-parasite`} className="input sm" value={m.parasite ?? ''} onChange={(e) => set({ parasite: e.target.value || undefined })} placeholder="P. berghei ANKA" />
      </div>
      <div className="field">
        <label htmlFor={`${m.id}-cell`}>Cell line</label>
        <input id={`${m.id}-cell`} className="input sm" value={m.cellLine ?? ''} onChange={(e) => set({ cellLine: e.target.value || undefined })} />
      </div>
      <label className="check">
        <input type="checkbox" checked={m.transfection} onChange={(e) => set({ transfection: e.target.checked })} />
        <span>The line came from a transfection</span>
      </label>
      <label className="check">
        <input type="checkbox" checked={m.infection} onChange={(e) => set({ infection: e.target.checked })} />
        <span>This step is the infection, so the day of the run is day 0</span>
      </label>
      <div className="field">
        <label htmlFor={`${m.id}-bleed`}>Tail bleeds every (days)</label>
        <input
          id={`${m.id}-bleed`}
          className="input sm num"
          type="number"
          min={1}
          max={365}
          value={m.bleedEveryDays ?? ''}
          onChange={(e) => set({ bleedEveryDays: e.target.value ? Math.max(1, Math.min(365, Math.round(Number(e.target.value)))) : undefined })}
          placeholder="from Settings"
        />
        <p className="hint">Left empty, the interval in Settings → Mouse House is used.</p>
      </div>
      <div className="field">
        <label htmlFor={`${m.id}-note`}>Note (optional)</label>
        <input id={`${m.id}-note`} className="input sm" value={m.note ?? ''} onChange={(e) => set({ note: e.target.value || undefined })} />
      </div>
      <MiceView m={m} />
    </div>
  )
}

/** The element as a locked protocol, an experiment and the bench read it. */
export function MiceView({ m }: { m: MiceModule }) {
  const { cages, mice } = useMouseHouse()
  const chosen = m.mouseIds.map((id) => mice.find((x) => x.id === id)).filter((x): x is Mouse => !!x)
  const gone = m.mouseIds.length - chosen.length
  const line = [
    m.parasite ? `Infected with ${m.parasite}` : '',
    m.cellLine ? `${m.cellLine}${m.transfection ? ', from a transfection' : ''}` : m.transfection ? 'From a transfection' : '',
    m.bleedEveryDays ? `Tail bleeds every ${m.bleedEveryDays} days` : '',
  ]
    .filter(Boolean)
    .join(' · ')
  return (
    <div className="mice-step">
      <div className="instrument-head">
        <span className="strong">
          {chosen.length} {chosen.length === 1 ? 'mouse' : 'mice'}
        </span>
        {m.infection && <span className="tag">Day 0 is the day of the run</span>}
        {gone > 0 && <span className="tag warn">{gone} no longer in the colony</span>}
      </div>
      {!chosen.length ? (
        <p className="muted">No mice chosen yet.</p>
      ) : (
        <ul className="plain">
          {chosen.map((x) => {
            const cage = cages.find((c) => c.id === x.cage_id)
            const g = groupOf(m, x.id)
            return (
              <li key={x.id}>
                <span className="num">{showMouse(x.number)}</span>
                {x.lab_no ? <span className="muted"> · {x.lab_no}</span> : null}
                {cage ? <span className="muted"> · {showCage(cage.number)}</span> : null}
                {g ? <span> · {g.name}</span> : null}
              </li>
            )
          })}
        </ul>
      )}
      {line && <div className="muted">{line}</div>}
      {m.note && <div className="muted">{m.note}</div>}
    </div>
  )
}
