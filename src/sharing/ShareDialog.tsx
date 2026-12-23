import { useEffect, useMemo, useState } from 'react'
import { AvatarPicture } from '../account/Avatar'
import { toExperiment, toProject } from '../domain/projects'
import { groupTemplates, toVersion, versionRow, type ProtocolVersion } from '../domain/protocols'
import { copyOf, sharedOut, type ShareItem } from '../domain/sharing'
import { useAction } from '../lib/useAction'
import { useLabState } from '../lab/useLab'
import { useOther, useRecords, useStorage } from '../storage/StorageProvider'
import { usePeople, useShareState } from './useShares'

interface Props {
  kind: ShareItem
  /** The project, the experiment or the protocol's template. A calendar has none. */
  id: string | null
  title: string
  /** The version on screen, for a protocol. */
  version?: ProtocolVersion
  /** Only to work on it together, under another name: the run's "Add people". */
  add?: true
}

/** The button in a page's head. Not on what is somebody else's, and not where the server cannot share. */
export function ShareButton(props: Props) {
  const [open, setOpen] = useState(false)
  const state = useShareState()
  const other = useOther()
  const mine = useIsMine(props)
  if (!state || other || !mine) return null
  return (
    <>
      <button type="button" className="btn" onClick={() => setOpen(true)}>
        {props.add ? 'Add people' : 'Share'}
      </button>
      {open && <ShareDialog {...props} onClose={() => setOpen(false)} />}
    </>
  )
}

function useIsMine({ kind, version }: Props) {
  const records = useRecords('protocol_versions')
  return kind !== 'protocol' || records.some((r) => r.id === version?.id)
}

function ShareDialog({ kind, id, title, version, add, onClose }: Props & { onClose: () => void }) {
  const { storage } = useStorage()
  const state = useShareState()
  const lab = useLabState()
  const { others, person } = usePeople()
  const { busy, error, setError, run } = useAction()
  const [to, setTo] = useState<string[]>([])
  const [mode, setMode] = useState<'copy' | 'collaborate'>(kind === 'calendar' || add ? 'collaborate' : 'copy')
  const [leave, setLeave] = useState<ReadonlySet<string>>(new Set())
  const [sent, setSent] = useState<string | null>(null)

  const projects = useRecords('projects')
  const experiments = useRecords('experiments')
  const versions = useRecords('protocol_versions', { lab: true })
  const plasmids = useRecords('plasmids', { lab: true })
  const primers = useRecords('primers', { lab: true })
  const copy = useMemo(
    () =>
      kind === 'calendar' || !id
        ? null
        : copyOf(
            kind,
            id,
            {
              projects: projects.map((r) => toProject(r.data)),
              experiments: experiments.map((r) => toExperiment(r.data)),
              templates: groupTemplates(versions.map((r) => toVersion(r.data))),
              rows: { projects: projects.map((r) => r.data), experiments: experiments.map((r) => r.data), plasmids: plasmids.map((r) => r.data), primers: primers.map((r) => r.data) },
            },
            versionRow,
            version,
          ),
    [kind, id, projects, experiments, versions, plasmids, primers, version],
  )
  const inLab = new Set([...plasmids, ...primers].filter((r) => r.lab).map((r) => r.id))

  useEffect(() => {
    const key = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [onClose])

  // Who works on it already is not asked again.
  const already = new Set(mode === 'collaborate' ? sharedOut(state, kind, id).map((s) => s.person) : [])
  const free = others.filter((p) => !to.includes(p.id) && !already.has(p.id))
  const names = to.map((x) => person(x).name)
  const who = names.length === 1 ? names[0] : 'Everyone'

  const send = () =>
    run(async () => {
      const project = kind === 'project' ? projects.find((r) => r.id === id) : undefined
      if (mode === 'collaborate' && project?.data.offloaded_at) await storage.bringBack(project.id)
      // What you just wrote has to be on the server before anybody can see it.
      const done = await storage.syncNow()
      if (done.offline) return setError('This needs a connection. Try again when you are online.')
      const payload = mode === 'copy' && copy ? { ...copy, plasmids: copy.plasmids.filter((r) => !leave.has(r.id)), primers: copy.primers.filter((r) => !leave.has(r.id)) } : null
      const n = await storage.shares!.send(to.filter((x) => !already.has(x)), kind, id, title, mode, payload)
      if (!n) return setError('Nothing was sent. They may have it already, or their account is no longer active.')
      setSent(`${names.join(', ')} ${names.length === 1 ? 'sees' : 'see'} it as soon as their Axolotl syncs, and can accept or decline.`)
    })

  const thing = kind === 'calendar' ? 'your calendar' : `this ${kind}`
  const tick = (ids: string[], on: boolean) =>
    setLeave((s) => {
      const next = new Set(s)
      for (const x of ids) if (on) next.delete(x)
        else next.add(x)
      return next
    })
  return (
    <>
      <div className="modal-scrim" onClick={onClose} aria-hidden="true" />
      <div className="modal share-dialog" role="dialog" aria-modal="true" aria-labelledby="share-title">
        <div className="row-between">
          <h2 className="h2" id="share-title">
            {add ? 'Add people to' : 'Share'} {thing}
          </h2>
          <button type="button" className="iconbtn" aria-label="Close" onClick={onClose}>
            ×
          </button>
        </div>
        {sent ? (
          <>
            <p role="status">
              <b>Sent.</b> {sent}
            </p>
            <div className="actions">
              <button type="button" className="btn primary" onClick={onClose}>
                Done
              </button>
            </div>
          </>
        ) : (
          <>
            <div className="field">
              <label htmlFor="share-to">With</label>
              <div className="share-to">
                {to.map((x) => (
                  <span key={x} className="share-chip">
                    <AvatarPicture avatar={person(x).avatar} size={26} label="" />
                    {person(x).name}
                    <button type="button" aria-label={`Leave out ${person(x).name}`} onClick={() => setTo(to.filter((y) => y !== x))}>
                      ×
                    </button>
                  </span>
                ))}
                {free.length > 0 && (
                  <select id="share-to" className="input sm" value="" onChange={(e) => e.target.value && setTo([...to, e.target.value])}>
                    <option value="">Add a person</option>
                    {free.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                )}
              </div>
              {!others.length && <p className="hint">Nobody else uses this Axolotl yet. An admin invites people in Settings → Admin.</p>}
            </div>
            {kind === 'calendar' ? (
              <p className="hint">They see all of your calendar and cannot change it. To-dos, notes and working hours stay yours.</p>
            ) : add ? null : (
              <div className="field">
                <span className="label">How</span>
                <div className="share-how" role="radiogroup" aria-label="How">
                  <button type="button" role="radio" aria-checked={mode === 'copy'} onClick={() => setMode('copy')}>
                    <b>Send a copy</b>
                    <span>{names.length === 1 ? `${who} gets their own, and changes it freely.` : 'They get their own, and change it freely.'}</span>
                  </button>
                  <button type="button" role="radio" aria-checked={mode === 'collaborate'} onClick={() => setMode('collaborate')}>
                    <b>Collaborate</b>
                    <span>One {kind}. You both see every change.</span>
                  </button>
                </div>
              </div>
            )}
            {copy && (mode === 'copy' ? <GoesWith copy={copy} kind={kind} leave={leave} inLab={inLab} tick={tick} /> : <p className="hint">{COLLABORATE[kind as Exclude<ShareItem, 'calendar'>]}</p>)}
            {error && (
              <p className="error" role="alert">
                {error}
              </p>
            )}
            <div className="row-between share-foot">
              <span className="muted small">{kind === 'protocol' && lab?.lab ? <>Also in the lab library: <b>{versions.find((r) => r.id === version?.id)?.lab ? 'yes' : 'no'}</b></> : null}</span>
              <span className="actions tight" style={{ paddingTop: 0 }}>
                <button type="button" className="btn" onClick={onClose}>
                  Cancel
                </button>
                <button type="button" className="btn primary" disabled={busy || !to.some((x) => !already.has(x))} onClick={() => void send()}>
                  {busy ? 'Sending…' : kind === 'calendar' ? 'Share it' : mode === 'copy' ? 'Send the copy' : 'Ask them'}
                </button>
              </span>
            </div>
          </>
        )}
      </div>
    </>
  )
}

const COLLABORATE = {
  protocol: 'Each version says who saved it. The plasmids and primers it uses come along to read. Only you can archive it.',
  experiment: 'In its runs they can tick steps and add notes, each with their name. Its protocols come along to read. Only you can start or finish a run, sign it or delete it. If you both edit the same box, the last save counts.',
  project: 'Everything in it comes along: sub-projects, experiments, their protocols, runs, and the notes and to-dos filed in it. In runs they can tick steps and add notes. Only you can start or finish a run, sign or delete.',
}

const count = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`

function GoesWith({ copy, kind, leave, inLab, tick }: { copy: ReturnType<typeof copyOf>; kind: ShareItem; leave: ReadonlySet<string>; inLab: ReadonlySet<string>; tick: (ids: string[], on: boolean) => void }) {
  const inside = [
    ...(kind === 'project' ? [copy.projects.length > 1 ? count(copy.projects.length - 1, 'sub-project') : '', count(copy.experiments.length, 'experiment')] : []),
    ...(kind !== 'protocol' ? [count(copy.protocol_versions.length, 'protocol')] : []),
  ].filter(Boolean)
  const primers = copy.primers.map((r) => r.id)
  if (!inside.length && !copy.plasmids.length && !primers.length) return null
  const note = (ids: string[]) => (ids.every((x) => inLab.has(x)) ? ', in the lab library' : '')
  return (
    <div className="field">
      <span className="label">Goes with it</span>
      {inside.length > 0 && <p className="hint">{inside.join(', ')}. Runs, signatures and attachments stay with you.</p>}
      {copy.plasmids.map((r) => (
        <label key={r.id} className="checkline">
          <input type="checkbox" checked={!leave.has(r.id)} onChange={(e) => tick([r.id], e.target.checked)} /> {String(r.name || 'Unnamed')} (plasmid{note([r.id])})
        </label>
      ))}
      {primers.length > 0 && (
        <label className="checkline">
          <input type="checkbox" checked={!leave.has(primers[0])} onChange={(e) => tick(primers, e.target.checked)} /> {count(primers.length, 'primer')}
          {note(primers)}
        </label>
      )}
      {(copy.plasmids.length > 0 || primers.length > 0) && <p className="hint">Somebody who has one of these already keeps their own.</p>}
    </div>
  )
}
