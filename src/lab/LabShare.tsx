import { useCallback, useMemo, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { twinOf, type ShareKind } from '../domain/labLibrary'
import { useAction } from '../lib/useAction'
import type { LocalRecord } from '../storage/cache'
import { useOptionalRecords, useOptionalStorage } from '../storage/StorageProvider'
import { possessive, useLabState, useNameOf } from './useLab'

const PATH: Partial<Record<ShareKind, string>> = { plasmids: '/plasmids', primers: '/primers', reagents: '/reagents' }

/** The id an item goes by: a protocol is all its versions, so it goes by its template. */
const itemId = (kind: ShareKind, r: LocalRecord) => (kind === 'protocol_versions' ? String(r.data.template_id) : r.id)

/**
 * One line on an item's page: whose it is and who sees it, with the button
 * that puts it in the lab library or takes it out. Nothing at all while you
 * are not in a lab.
 */
export function LabShare({ kind, id }: { kind: ShareKind; id: string }) {
  const storage = useOptionalStorage()
  const state = useLabState()
  const nameOf = useNameOf()
  const records = useOptionalRecords(kind, { lab: true })
  const { busy, error, setError, run } = useAction()
  const rec = records.find((r) => itemId(kind, r) === id)
  const twin = useMemo(() => (rec && !rec.owner ? twinOf(kind, rec, records) : undefined), [kind, rec, records])
  if (!storage?.lab || !state?.lab || !rec) return null
  const lab = state.lab.name

  const share = (on: boolean) =>
    run(async () => {
      // What you just wrote has to be on the server before it can be shared.
      const sent = await storage.syncNow()
      if (sent.offline) return setError('This needs a connection. Try again when you are online.')
      const n = await storage.lab!.share(kind, [id], on)
      await storage.syncNow()
      if (!n && on && !rec.lab) setError('Nothing changed. If a change of yours was refused by the server, sort that out first (the sync line says so).')
    })

  const whose = possessive(nameOf(rec.owner))
  return (
    <div className="lab-share">
      <p className="hint">
        {rec.owner ? (
          <>
            <span className="tag live">{whose}</span> In the {lab} library.
            {state.lab.edit_rule === 'adder' && !state.admin && ' You can use it; to change it, make a copy.'}
          </>
        ) : rec.lab ? (
          <>
            <span className="tag live">Lab</span> In the {lab} library. {state.lab.edit_rule === 'everyone' ? 'Everyone in the lab can use and edit it.' : 'Everyone in the lab can use it.'}
          </>
        ) : (
          'Only you see this.'
        )}
        {(!rec.owner || state.admin) && (
          <button type="button" className="linkbtn" disabled={busy} onClick={() => void share(!rec.lab)}>
            {busy ? 'Working…' : rec.lab ? 'Take it out of the library' : 'Put it in the lab library'}
          </button>
        )}
      </p>
      {twin && (
        <p className="hint twin">
          The library already has this one: <Link to={`${PATH[kind]}/${twin.id}`}>{String(twin.data.name || 'unnamed')}</Link> ({twin.owner ? possessive(nameOf(twin.owner)) : 'yours'}).
        </p>
      )}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </div>
  )
}

/** For a list: the small mark behind a name, saying it is in the library or whose it is. */
export function useLabMark(kind: ShareKind): (id: string) => ReactNode {
  const records = useOptionalRecords(kind, { lab: true })
  const nameOf = useNameOf()
  const marks = useMemo(() => new Map(records.filter((r) => r.lab || r.owner).map((r) => [itemId(kind, r), r.owner ?? null])), [records, kind])
  return useCallback(
    (id) => {
      const owner = marks.get(id)
      if (owner === undefined) return null
      return <span className="tag live lab-mark" title={owner ? `${possessive(nameOf(owner))}, in the lab library` : 'Yours, in the lab library'}>{owner ? nameOf(owner) : 'Lab'}</span>
    },
    [marks, nameOf],
  )
}
