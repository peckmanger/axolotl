import { useMemo, type ReactNode } from 'react'
import { possessive } from '../lab/useLab'
import { numberFor, sharedOut } from '../domain/sharing'
import { useAction } from '../lib/useAction'
import type { Kind } from '../storage/kinds'
import { OtherScope, useOther, useRecords, useStorage, type ScopeOfOther } from '../storage/StorageProvider'
import { usePeople, useShareState, useTogether } from './useShares'

/**
 * Around a page about one thing. When somebody shares that thing with you,
 * everything inside lists what is theirs; when it is your own, or the lab's,
 * this does nothing.
 */
export function Shared({ kind, id, children }: { kind: Kind; id: string | undefined; children: ReactNode }) {
  const state = useShareState()
  const together = useTogether()
  const { person } = usePeople()
  const records = useRecords(kind, { includeDeleted: true, shared: true })
  const projects = useRecords('projects', { includeDeleted: true, shared: true })
  const scope = useMemo((): ScopeOfOther | null => {
    const rec = id ? records.find((r) => r.shared && (kind === 'protocol_versions' ? r.data.template_id : r.id) === id) : undefined
    if (!rec?.owner) return null
    const may = kind === 'projects' || kind === 'experiments' || kind === 'protocol_versions' ? !!state?.edit[kind].includes(id!) : kind === 'runs' && !!together && !!state?.edit.experiments.includes(String(rec.data.experiment_ref))
    return {
      owner: rec.owner,
      name: person(rec.owner).name,
      edit: may || !!rec.lab, // the lab's own rules decide then
      number: numberFor(state, projects.filter((p) => p.owner === rec.owner).map((p) => ({ id: p.id, code: String(p.data.code ?? '') }))),
    }
  }, [records, projects, state, together, person, kind, id])
  return <OtherScope.Provider value={scope}>{children}</OtherScope.Provider>
}

/** One line under the page head: who works on this with you, and who changed it last. Nothing for what is only yours. */
export function SharedStrip({ kind, id, version }: { kind: 'project' | 'experiment' | 'protocol'; id: string; version?: string }) {
  const { storage } = useStorage()
  const other = useOther()
  const state = useShareState()
  const { person } = usePeople()
  const { busy, error, run } = useAction()
  const records = useRecords(kind === 'project' ? 'projects' : kind === 'experiment' ? 'experiments' : 'protocol_versions', { lab: kind === 'protocol', shared: true })
  const rec = records.find((r) => r.id === (version ?? id))
  const out = sharedOut(state, kind, id)
  // Shared through the project it is in, or changed by somebody else once: worth saying too.
  // (Not when they have left and this device does not know them.)
  if (!other && !out.length && !(rec?.changedBy && person(rec.changedBy).known)) return null
  const lastBy = rec?.changedBy ?? rec?.owner
  const last = rec && (!rec.dirty && lastBy && lastBy !== state?.me ? person(lastBy).name : 'you')
  const stop = (share: string, name: string) => {
    if (!confirm(`Stop working on this with ${name}? It goes from their devices the next time they sync. What they changed stays.`)) return
    void run(() => storage.shares!.stop(share))
  }
  return (
    <div className="lab-share shared-strip">
      <p className="hint">
        {other ? (
          <>
            <span className="tag live">{possessive(other.name)}</span>
            {other.edit ? ' You both work on this one, and you both see every change.' : ' Shared with you to read.'}
          </>
        ) : out.length ? (
          <>
            <span className="tag live">Shared</span>
            {out.map((s) => {
              const name = person(s.person).name
              return (
                <span key={s.id}>
                  {name}
                  {s.state === 'pending' && ' (has not answered yet)'}{' '}
                  <button type="button" className="linkbtn" disabled={busy} onClick={() => stop(s.id, name)}>
                    Stop
                  </button>
                </span>
              )
            })}
          </>
        ) : null}
        {last && <span className="muted">Last saved by {last}</span>}
      </p>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </div>
  )
}
