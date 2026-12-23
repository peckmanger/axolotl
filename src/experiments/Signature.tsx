import { useState } from 'react'
import { useAccountEmail } from '../auth/AuthProvider'
import { experimentRow, type Experiment } from '../domain/projects'
import { addCorrection, isSigned, sign } from '../domain/signing'
import { COMPUTER } from '../lib/platform'
import { useAction } from '../lib/useAction'
import { Witnesses } from '../sharing/Witnesses'
import { useStorage } from '../storage/StorageProvider'

const when = (iso: string) => new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })

/** The signed-in account, which is who signs and who corrects. */
export function useAuthor(): string {
  return useAccountEmail()
}

/**
 * Signing, and the corrections that follow. Before signing: a button. After:
 * who signed and when, every correction in order, and a form to add one.
 */
export function SignatureSection({ x, canAuthor, openRuns }: { x: Experiment; canAuthor: boolean; openRuns: number }) {
  const { storage } = useStorage()
  const author = useAuthor()
  const { busy, error, run } = useAction()
  const [adding, setAdding] = useState(false)
  const [reason, setReason] = useState('')
  const [text, setText] = useState('')
  const corrections = x.corrections ?? []

  if (!isSigned(x)) {
    if (!canAuthor) return null
    const doSign = () => {
      if (
        !confirm(
          `Sign ${x.name}?\n\nOnce signed, the write-up, details, set-up and calculations can no longer be edited. Anything that needs changing afterwards is added as a correction, with the time, your name and the reason, and the signed version stays as it is.`,
        )
      )
        return
      void run(() => storage.save('experiments', experimentRow(sign({ ...x, status: x.status === 'cancelled' ? 'cancelled' : 'done' }, author))))
    }
    return (
      <section className="section" aria-labelledby="s-sign">
        <h2 className="h2" id="s-sign">
          Sign and finalise
        </h2>
        <p className="hint">
          When the write-up is complete, sign it. From then on it is fixed: corrections are added underneath, with a timestamp, your name and the reason, and the
          original stays as signed. A second person can then sign as a witness.
        </p>
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        {openRuns > 0 && <p className="notice">Finish or abandon the open run first: a signed experiment no longer changes.</p>}
        <div className="actions">
          <button className="btn primary" onClick={doSign} disabled={busy || openRuns > 0 || !author}>
            Sign experiment
          </button>
        </div>
      </section>
    )
  }

  const submit = () =>
    run(async () => {
      await storage.save('experiments', experimentRow(addCorrection(x, { author, reason, text })))
      setReason('')
      setText('')
      setAdding(false)
    })

  return (
    <section className="section" aria-labelledby="s-sign">
      <div className="row-between">
        <h2 className="h2" id="s-sign">
          Signed
        </h2>
        <span className="tag ok">Locked</span>
      </div>
      <p className="notice" role="status">
        Signed by <strong className="keepcase">{x.signed_by}</strong> on {when(x.signed_at!)}. The record below is exactly as signed; changes are added as corrections.
      </p>
      <Witnesses x={x} />
      {corrections.length > 0 && (
        <ol className="corrections" aria-label="Corrections">
          {corrections.map((c, i) => (
            <li key={c.id} className="correction">
              <div className="muted small">
                Correction {i + 1} · {when(c.at)} · <span className="keepcase">{c.author}</span>
              </div>
              <div>
                <span className="strong">Reason:</span> {c.reason}
              </div>
              <div className="pre">{c.text}</div>
            </li>
          ))}
        </ol>
      )}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {canAuthor ? (
        adding ? (
          <div className="stack" style={{ paddingTop: 12 }}>
            <div className="field">
              <label htmlFor="corr-reason">Why is a correction needed?</label>
              <input id="corr-reason" className="input" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. wrong concentration noted in the results" />
            </div>
            <div className="field">
              <label htmlFor="corr-text">Correction</label>
              <textarea id="corr-text" className="input" rows={4} value={text} onChange={(e) => setText(e.target.value)} placeholder="What the record should say" />
            </div>
            <p className="hint">Added with today&apos;s date and time and your name ({author || 'unknown'}). It cannot be edited or removed later.</p>
            <div className="actions">
              <button className="btn primary" onClick={() => void submit()} disabled={busy || !reason.trim() || !text.trim() || !author}>
                Add correction
              </button>
              <button className="btn" onClick={() => setAdding(false)} disabled={busy}>
                Cancel
              </button>
            </div>
          </div>
        ) : (
          <div className="actions">
            <button className="btn" onClick={() => setAdding(true)}>
              + Add correction
            </button>
          </div>
        )
      ) : (
        <p className="hint">Corrections are added on the {COMPUTER}.</p>
      )}
    </section>
  )
}
