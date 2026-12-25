import { lazy, Suspense, useCallback, useEffect, useState, type FormEvent } from 'react'
import { hashInviteCode, newInviteCode, normaliseEmail } from '../../supabase/functions/_shared/people'
import { cloudSize, shareBytes, shareUsed } from '../domain/cloudShare'
import { useBackupSettings } from '../lib/backupStore'
import { useAction } from '../lib/useAction'
import { SidePanel } from '../shell/SidePanel'
import { useStorage } from '../storage/StorageProvider'
import { HandOver } from './HandOver'
import { PersonLine } from './PersonLine'
import { useLabState } from './useLab'

const SignUpPreview = lazy(() => import('../welcome/SignUpPreview').then((m) => ({ default: m.SignUpPreview })))

// Settings → Admin (V2.32.0), shown to admins only: who uses Axolotl, which
// lab they are in, and letting somebody in. The database checks every one of
// these again, so hiding the page is a courtesy and not the lock.

interface Person {
  id: string
  email: string
  name: string | null
  avatar: { animal: string; colour: string } | null
  lab: string | null
  wants: string | null
  admin: boolean
  deactivated_at: string | null
  last_sign_in_at: string | null
  bytes: number
}
interface Lab {
  id: string
  name: string
  edit_rule: 'everyone' | 'adder'
}
interface Overview {
  labs: Lab[]
  people: Person[]
  invitations: { id: string; kind: 'invite' | 'reset'; email: string; lab: string | null; expires_at: string }[]
}
interface Made {
  kind: 'invite' | 'reset'
  code: string
  email: string
  until: Date
}

const day = (d: Date | string) => new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })

/** The message to paste into a mail or a chat. */
export function inviteMessage(m: Made, origin: string): string {
  const link = `${origin}#invite=${m.code}`
  const what = m.kind === 'invite' ? 'You are invited to Axolotl, our lab companion.' : 'Here is a code to get back into Axolotl.'
  return `${what}\n\nOpen this link on your computer:\n${link}\n\nSign in with ${m.email} and choose a password. The code is ${m.code}. It works once, until ${day(m.until)}.${m.kind === 'invite' ? '\n\nYou also need an authenticator app, such as Apple Passwords or Google Authenticator.' : ''}`
}

function MadeCode({ made }: { made: Made }) {
  const [copied, setCopied] = useState(false)
  return (
    <div className="invite-ready" role="status">
      <span className="label">{made.kind === 'invite' ? 'Invitation ready' : 'Reset code ready'}</span>
      <strong className="invite-code">{made.code}</strong>
      <p>
        Works once, only for {made.email}, until {day(made.until)}. It is not shown again.
      </p>
      <button
        type="button"
        className="btn primary"
        onClick={() => void navigator.clipboard.writeText(inviteMessage(made, window.location.origin + import.meta.env.BASE_URL)).then(() => setCopied(true))}
      >
        {copied ? 'Copied' : 'Copy the message'}
      </button>
      <p className="hint">The message holds the link and the code. Send it yourself, by email or chat.</p>
    </div>
  )
}

export function AdminSettings() {
  const { storage } = useStorage()
  const state = useLabState()
  const { cloudMb } = useBackupSettings()
  const [all, setAll] = useState<Overview | null>(null)
  const { busy, error, setError, run } = useAction()
  const [panel, setPanel] = useState<{ what: 'invite' } | { what: 'person'; id: string } | { what: 'lab'; lab: Lab | null } | null>(null)
  const [preview, setPreview] = useState(false)
  const [made, setMade] = useState<Made | null>(null)
  const remote = storage.lab?.remote
  const admin = !!state?.admin

  const load = useCallback(async () => {
    if (remote && admin) setAll(await remote.call<Overview>('admin_overview'))
  }, [remote, admin])
  useEffect(() => {
    load().catch(() => setError('This page needs a connection.'))
  }, [load, setError])

  if (state === undefined) return null
  if (!admin || !remote)
    return (
      <section className="section">
        <p className="hint">Only an admin sees this page.</p>
      </section>
    )

  const act = (fn: () => Promise<unknown>) =>
    run(async () => {
      await fn()
      await Promise.all([load(), storage.lab!.refresh()])
      return true
    })
  const open = (p: NonNullable<typeof panel>) => (setMade(null), setError(null), setPanel(p))
  const labName = (id: string | null) => all?.labs.find((l) => l.id === id)?.name ?? null

  const makeCode = async (kind: 'invite' | 'reset', email: string, send: (hash: string) => Promise<unknown>, days: number) => {
    const code = newInviteCode()
    const hash = await hashInviteCode(email, code)
    if (await act(() => send(hash))) setMade({ kind, code, email: normaliseEmail(email), until: new Date(Date.now() + days * 86_400_000) })
  }

  const groups: { title: string; people: Person[] }[] = all
    ? [
        ...all.labs.map((l) => ({ title: l.name, people: all.people.filter((p) => p.lab === l.id && !p.deactivated_at) })),
        { title: 'Without a lab', people: all.people.filter((p) => !p.lab && !p.deactivated_at) },
        { title: 'Deactivated', people: all.people.filter((p) => p.deactivated_at) },
      ].filter((g) => g.people.length)
    : []
  const asking = all?.people.filter((p) => p.wants && !p.deactivated_at) ?? []
  const active = all?.people.filter((p) => !p.deactivated_at) ?? []
  const admins = active.filter((p) => p.admin).length
  const members = active.length - admins
  const shareOf = (p: Person) => shareBytes(cloudMb, { admin: p.admin, admins, members })
  const chosen = panel?.what === 'person' ? all?.people.find((p) => p.id === panel.id) : undefined

  return (
    <>
      <div className="actions" style={{ paddingTop: 0 }}>
        <button className="btn primary" disabled={!all} onClick={() => open({ what: 'invite' })}>
          Invite someone
        </button>
        <button className="btn" disabled={!all} onClick={() => open({ what: 'lab', lab: null })}>
          New lab
        </button>
        <button className="btn" onClick={() => setPreview(true)}>
          Preview the sign-up
        </button>
      </div>
      {preview && (
        <Suspense fallback={null}>
          <SignUpPreview onClose={() => setPreview(false)} />
        </Suspense>
      )}
      {error && !panel && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {!all && !error && <p className="hint">Loading…</p>}

      {asking.length > 0 && (
        <section className="section" aria-labelledby="a-ask">
          <h2 className="h2" id="a-ask">
            Waiting for a lab
          </h2>
          {asking.map((p) => (
            <div className="row" key={p.id}>
              <span className="grow">
                <PersonLine id={p.id} name={p.name} avatar={p.avatar} under={`asks for ${labName(p.wants)}${p.lab ? `, now in ${labName(p.lab)}` : ''}`} />
              </span>
              <button className="btn" disabled={busy} aria-label={`Move ${p.name ?? p.email} to ${labName(p.wants)}`} onClick={() => void act(() => remote.call('admin_move', { p_user: p.id, p_lab: p.wants }))}>
                Move them
              </button>
              <button className="linkbtn" disabled={busy} aria-label={`Leave ${p.name ?? p.email} where they are`} onClick={() => void act(() => remote.call('admin_move', { p_user: p.id, p_lab: p.lab }))}>
                No
              </button>
            </div>
          ))}
        </section>
      )}

      {groups.map((g) => (
        <section className="section" key={g.title} aria-label={g.title}>
          <h2 className="h2">{g.title}</h2>
          <div className="table-wrap">
            <table className="tbl rows people">
              <thead>
                <tr>
                  <th>Person</th>
                  <th>Role</th>
                  <th>Last signed in</th>
                  <th>Cloud use</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {g.people.map((p) => (
                  <tr key={p.id}>
                    <td>
                      <PersonLine id={p.id} name={p.name} avatar={p.avatar} under={p.email} />
                    </td>
                    <td>{p.admin ? 'Admin' : 'Member'}</td>
                    <td>{p.last_sign_in_at ? day(p.last_sign_in_at) : 'never'}</td>
                    <td className="num">
                      {p.deactivated_at ? (
                        <span className="keepcase">{cloudSize(p.bytes)}</span>
                      ) : (
                        <>
                          <span className="keepcase">
                            {cloudSize(p.bytes)} of {cloudSize(shareOf(p))}
                          </span>
                          <div className="meter thin" role="img" aria-label={`${shareUsed(p.bytes, shareOf(p))} of their share used`}>
                            <span style={{ width: `${Math.min(100, (100 * p.bytes) / shareOf(p))}%` }} />
                          </div>
                        </>
                      )}
                    </td>
                    <td>
                      <button className="linkbtn" aria-label={`Change ${p.name ?? p.email}`} onClick={() => open({ what: 'person', id: p.id })}>
                        Change
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ))}

      {all && (
        <p className="hint">
          Cloud use: half of the {cloudMb} MB is the admin’s, and everybody else shares the other half equally. The bar is how full that share is. Nothing is blocked when somebody goes over.
        </p>
      )}

      {all && (
        <section className="section" aria-labelledby="a-labs">
          <h2 className="h2" id="a-labs">
            Labs
          </h2>
          {all.labs.length === 0 && <p className="hint">No lab yet. Make one, then put people in it. Everyone in a lab shares its library.</p>}
          {all.labs.map((l) => (
            <div className="row" key={l.id}>
              <span className="grow">
                <span className="strong">{l.name}</span>
                <small className="muted block">{l.edit_rule === 'everyone' ? 'Everyone edits what is in the library' : 'Only whoever added an item edits it'}</small>
              </span>
              <button className="linkbtn" aria-label={`Change ${l.name}`} onClick={() => open({ what: 'lab', lab: l })}>
                Change
              </button>
            </div>
          ))}
        </section>
      )}

      {all && all.invitations.length > 0 && (
        <section className="section" aria-labelledby="a-inv">
          <h2 className="h2" id="a-inv">
            Waiting to be used
          </h2>
          {all.invitations.map((i) => (
            <div className="row" key={i.id}>
              <span className="grow">
                <span className="strong">{i.email}</span>
                <small className="muted block">{[i.kind === 'invite' ? 'Invitation' : 'Reset', labName(i.lab), `until ${day(i.expires_at)}`].filter(Boolean).join(' · ')}</small>
              </span>
              <button className="linkbtn" disabled={busy} aria-label={`Withdraw the code for ${i.email}`} onClick={() => void act(() => remote.call('admin_cancel_invitation', { p_id: i.id }))}>
                Withdraw
              </button>
            </div>
          ))}
          <p className="hint">A code is only ever shown when it is made. If one got lost, invite the same address again and the old code stops working.</p>
        </section>
      )}

      {panel && all && (
        <SidePanel
          title={panel.what === 'invite' ? 'Invite someone' : panel.what === 'lab' ? (panel.lab ? panel.lab.name : 'New lab') : chosen?.name || chosen?.email || 'Person'}
          onClose={() => (setPanel(null), setMade(null), setError(null))}
        >
          {error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}
          {panel.what === 'invite' && !made && (
            <InviteForm labs={all.labs} mine={state?.lab?.id ?? null} busy={busy} onInvite={(email, lab) => void makeCode('invite', email, (h) => remote.call('admin_invite', { p_email: email, p_lab: lab, p_hash: h }), 7)} />
          )}
          {panel.what === 'lab' && (
            <LabForm
              lab={panel.lab}
              busy={busy}
              onSave={(name, rule) => void act(() => remote.call('admin_save_lab', { p_id: panel.lab?.id ?? null, p_name: name, p_edit_rule: rule })).then((ok) => ok && setPanel(null))}
            />
          )}
          {chosen && !made && (
            <PersonForm
              p={chosen}
              successors={all.people.filter((p) => !p.deactivated_at).map((p) => ({ id: p.id, name: p.name || p.email }))}
              labs={all.labs}
              me={state!.me}
              busy={busy}
              onMove={(lab) => void act(() => remote.call('admin_move', { p_user: chosen.id, p_lab: lab }))}
              onAdmin={(on) => void act(() => remote.call('admin_set_admin', { p_user: chosen.id, p_on: on }))}
              onActive={(on) => void act(() => remote.setActive(chosen.id, on))}
              onReset={(wipe) => void makeCode('reset', chosen.email, (h) => remote.call('admin_reset', { p_user: chosen.id, p_hash: h, p_wipe_mfa: wipe }), 1)}
            />
          )}
          {made && <MadeCode made={made} />}
        </SidePanel>
      )}
    </>
  )
}

function LabSelect({ id, labs, value, onChange, disabled }: { id: string; labs: Lab[]; value: string | null; onChange: (id: string | null) => void; disabled?: boolean }) {
  return (
    <div className="field">
      <label htmlFor={id}>Lab</label>
      <select id={id} className="input" value={value ?? ''} disabled={disabled} onChange={(e) => onChange(e.target.value || null)}>
        <option value="">No lab</option>
        {labs.map((l) => (
          <option key={l.id} value={l.id}>
            {l.name}
          </option>
        ))}
      </select>
    </div>
  )
}

function InviteForm({ labs, mine, busy, onInvite }: { labs: Lab[]; mine: string | null; busy: boolean; onInvite: (email: string, lab: string | null) => void }) {
  const [email, setEmail] = useState('')
  const [lab, setLab] = useState(mine)
  return (
    <form
      className="stack"
      onSubmit={(e: FormEvent) => {
        e.preventDefault()
        onInvite(email, lab)
      }}
    >
      <div className="field">
        <label htmlFor="a-email">Email</label>
        <input id="a-email" className="input" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
      </div>
      <LabSelect id="a-lab" labs={labs} value={lab} onChange={setLab} />
      <p className="hint">You get a link with a code to send them yourself. Nothing is emailed.</p>
      <button className="btn primary" disabled={busy || !/^\S+@\S+\.\S+$/.test(email.trim())}>
        Make the invitation
      </button>
    </form>
  )
}

function LabForm({ lab, busy, onSave }: { lab: Lab | null; busy: boolean; onSave: (name: string, rule: Lab['edit_rule']) => void }) {
  const [name, setName] = useState(lab?.name ?? '')
  const [rule, setRule] = useState<Lab['edit_rule']>(lab?.edit_rule ?? 'everyone')
  return (
    <form
      className="stack"
      onSubmit={(e) => {
        e.preventDefault()
        onSave(name, rule)
      }}
    >
      <div className="field">
        <label htmlFor="l-name">Name</label>
        <input id="l-name" className="input" maxLength={80} value={name} onChange={(e) => setName(e.target.value)} />
      </div>
      <div className="field">
        <label htmlFor="l-rule">Who edits what is in the library</label>
        <select id="l-rule" className="input" value={rule} onChange={(e) => setRule(e.target.value as Lab['edit_rule'])}>
          <option value="everyone">Everyone in the lab</option>
          <option value="adder">Only whoever added it, and admins</option>
        </select>
      </div>
      <button className="btn primary" disabled={busy || !name.trim()}>
        Save
      </button>
    </form>
  )
}

function PersonForm({
  p,
  successors,
  labs,
  me,
  busy,
  onMove,
  onAdmin,
  onActive,
  onReset,
}: {
  p: Person
  successors: { id: string; name: string }[]
  labs: Lab[]
  me: string
  busy: boolean
  onMove: (lab: string | null) => void
  onAdmin: (on: boolean) => void
  onActive: (on: boolean) => void
  onReset: (wipe: boolean) => void
}) {
  const [wipe, setWipe] = useState(false)
  const name = p.name || p.email
  return (
    <div className="stack">
      <p className="hint">{p.email}</p>
      <LabSelect id="p-lab" labs={labs} value={p.lab} disabled={busy} onChange={onMove} />
      <p className="hint">Somebody who moves leaves what they shared in the library of the lab they came from.</p>
      {p.id === me ? (
        <p className="hint">This is you. Another admin has to change your role or close your account.</p>
      ) : (
        <>
          <label className="check">
            <input type="checkbox" checked={p.admin} disabled={busy} onChange={(e) => confirm(e.target.checked ? `Make ${name} an admin? They can then invite, move and deactivate people, you included.` : `Take the admin role away from ${name}?`) && onAdmin(!p.admin)} />
            Admin
          </label>
          <div className="field">
            <span className="label">Reset access</span>
            <p className="hint">Makes a code, good for a day, with which {name} chooses a new password.</p>
            <label className="check">
              <input type="checkbox" checked={wipe} onChange={(e) => setWipe(e.target.checked)} />
              Also remove their authenticator, because they lost it
            </label>
            <div className="actions">
              <button type="button" className="btn" disabled={busy} onClick={() => onReset(wipe)}>
                Make a reset code
              </button>
            </div>
          </div>
          <div className="field">
            <span className="label">{p.deactivated_at ? 'Deactivated' : 'Deactivate'}</span>
            <p className="hint">{p.deactivated_at ? `Closed since ${day(p.deactivated_at)}. Nothing was deleted.` : `${name} can no longer sign in. Nothing is deleted, and the lab keeps what they shared.`}</p>
            <div className="actions">
              <button
                type="button"
                className={p.deactivated_at ? 'btn' : 'btn danger'}
                disabled={busy}
                onClick={() => (p.deactivated_at || confirm(`Deactivate ${name}?`)) && onActive(!!p.deactivated_at)}
              >
                {p.deactivated_at ? 'Let them back in' : 'Deactivate'}
              </button>
            </div>
          </div>
          {p.deactivated_at && <HandOver key={p.id} id={p.id} name={name} people={successors} />}
        </>
      )}
    </div>
  )
}
