import { COMPUTER } from '../lib/platform'
import { useEffect, useMemo, useRef, useState } from 'react'
import {
  ATTACHMENT_KINDS,
  attachmentName,
  attachmentPath,
  attachmentRow,
  guessKind,
  nextUploadNumber,
  toAttachment,
  type Attachment,
  type AttachmentKind,
  type Mark,
} from '../domain/attachments'
import { today } from '../domain/calendar'
import type { Experiment } from '../domain/projects'
import { BINARY_EXT, MAX_BINARY_BYTES } from '../storage/folder/folderStore'
import { useAction } from '../lib/useAction'
import { useCanWrite, useOther, useRecords, useStorage } from '../storage/StorageProvider'
import { Annotator } from './Annotator'

// An experiment's files. They are kept in the Mac folder only — the record
// here says what exists and how it is marked up, so the phone can show that
// there is a blot without carrying it. Renaming on the way in is what makes
// the folder readable in six months: code, date, number, original name.

const ACCEPT = BINARY_EXT.map((e) => `.${e}`).join(',')

export function useAttachments(experimentId: string): Attachment[] {
  const records = useRecords('attachments')
  return useMemo(
    () =>
      records
        .map((r) => toAttachment(r.data))
        .filter((a) => a.experiment_ref === experimentId && !a.deleted_at)
        .sort((a, b) => a.file_name.localeCompare(b.file_name)),
    [records, experimentId],
  )
}

export function Attachments({ experiment }: { experiment: Experiment }) {
  const { storage } = useStorage()
  const { canWrite, reason } = useCanWrite('attachments')
  const attachments = useAttachments(experiment.id)
  const { busy, error, run } = useAction()
  const [said, setSaid] = useState<string | null>(null)
  const input = useRef<HTMLInputElement>(null)
  const signedAt = experiment.signed_at ?? null

  const addFiles = (files: FileList | null) => {
    if (!files?.length) return
    void run(async () => {
      let n = nextUploadNumber(attachments)
      const added: string[] = []
      for (const file of Array.from(files)) {
        if (file.size > MAX_BINARY_BYTES) throw new Error(`${file.name} is ${Math.round(file.size / 1024 / 1024)} MB, over the ${MAX_BINARY_BYTES / 1024 / 1024} MB limit.`)
        const a: Attachment = {
          id: crypto.randomUUID(),
          experiment_ref: experiment.id,
          project_id: experiment.project_id,
          file_name: attachmentName(experiment.code, experiment.planned_date ?? today(), n++, file.name),
          original_name: file.name,
          mime: file.type || '',
          bytes: file.size,
          kind: guessKind(file.name),
          caption: null,
          marks: [],
          added_at: new Date().toISOString(),
        }
        // The file goes in the folder first: if that fails there is no record
        // pointing at something that is not there.
        await storage.folder.writeBinary(attachmentPath(a), file)
        await storage.save('attachments', attachmentRow(a))
        added.push(a.file_name)
      }
      if (input.current) input.current.value = ''
      setSaid(`Filed as ${added.join(', ')}`)
      setTimeout(() => setSaid(null), 6000)
    })
  }

  const other = useOther()
  const save = (a: Attachment) => run(() => storage.save('attachments', attachmentRow(a)))
  const remove = (a: Attachment) => {
    if (!confirm(`Take “${a.file_name}” off this experiment? The file itself stays in the lab book folder.`)) return
    void save({ ...a, deleted_at: new Date().toISOString() })
  }

  return (
    <section className="section" aria-labelledby="s-files">
      <div className="row-between">
        <h2 className="h2" id="s-files">
          Attachments
        </h2>
        {canWrite && (
          <label className="btn" style={{ cursor: 'pointer' }}>
            Add files
            <input ref={input} type="file" accept={ACCEPT} multiple aria-label="Add files" style={{ display: 'none' }} disabled={busy} onChange={(e) => addFiles(e.target.files)} />
          </label>
        )}
      </div>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {said && (
        <p className="notice" role="status">
          {said}
        </p>
      )}
      {other ? (
        <p className="hint">The files stay on {other.name}’s computer. Attachments cannot be shared yet.</p>
      ) : storage.role === 'viewer' ? (
        <p className="hint">Images and documents stay on your {COMPUTER}, in the lab book folder. They are not stored in the cloud, so the phone does not list them.</p>
      ) : (
        <>
          {!canWrite && <p className="hint">{reason ?? `Files live in the lab book folder on the ${COMPUTER}.`}</p>}
          {signedAt && (
            <p className="hint">
              Signed: the files attached before signing, and their marks, are fixed. A file added since is labelled as added after signing.
            </p>
          )}
          {attachments.length === 0 ? (
            <div className="row muted">Nothing attached yet.</div>
          ) : (
            attachments.map((a) => {
              const late = !!signedAt && a.added_at > signedAt
              const fixed = !!signedAt && !late
              return (
                <AttachmentCard key={a.id} a={a} canEdit={canWrite && !fixed} late={late} onSave={(next) => void save(next)} onRemove={() => remove(a)} />
              )
            })
          )}
        </>
      )}
      {canWrite && (
        <p className="hint">
          Images and PDFs up to {MAX_BINARY_BYTES / 1024 / 1024} MB. Each one is renamed with this experiment's code, the date and an upload number, and kept in{' '}
          <code>attachments/files</code> in your lab book folder. Nothing is uploaded to the server.
        </p>
      )}
    </section>
  )
}

function AttachmentCard({ a, canEdit, late, onSave, onRemove }: { a: Attachment; canEdit: boolean; late?: boolean; onSave: (a: Attachment) => void; onRemove: () => void }) {
  const url = useAttachmentUrl(a)
  const [open, setOpen] = useState(false)
  const marks = (next: Mark[]) => onSave({ ...a, marks: next })

  return (
    <div className="attach">
      <div className="attach-head">
        <span className="grow">
          <span className="strong num">{a.file_name}</span>
          <span className="muted small">
            {ATTACHMENT_KINDS.find((k) => k.id === a.kind)?.label} · {Math.max(1, Math.round(a.bytes / 1024))} KB · was {a.original_name}
            {a.marks.length ? ` · ${a.marks.length} mark${a.marks.length === 1 ? '' : 's'}` : ''}
            {late ? ` · added after signing, ${new Date(a.added_at).toLocaleString()}` : ''}
          </span>
        </span>
        <button type="button" className="btn" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
          {open ? 'Close' : 'Open'}
        </button>
        {canEdit && (
          <button type="button" className="btn danger" onClick={onRemove}>
            Remove
          </button>
        )}
      </div>
      {open && !url && <p className="hint">The picture itself is in the lab book folder on the {COMPUTER}. The marks below travel with the record.</p>}
      {open && (
        <div className="stack">
          {canEdit && (
            <div className="grid2">
              <div className="field">
                <label htmlFor={`k-${a.id}`}>What it is</label>
                <select id={`k-${a.id}`} className="input" value={a.kind} onChange={(e) => onSave({ ...a, kind: e.target.value as AttachmentKind })}>
                  {ATTACHMENT_KINDS.map((k) => (
                    <option key={k.id} value={k.id}>
                      {k.label} — {k.hint}
                    </option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label htmlFor={`c-${a.id}`}>Caption</label>
                <input id={`c-${a.id}`} className="input" value={a.caption ?? ''} placeholder="What this shows" onChange={(e) => onSave({ ...a, caption: e.target.value || null })} />
              </div>
            </div>
          )}
          <Annotator attachment={a} url={url} canEdit={canEdit} onChange={marks} />
        </div>
      )}
    </div>
  )
}

/** The file's bytes from the folder, as a URL for an <img>. Null on the phone. */
function useAttachmentUrl(a: Attachment): string | null {
  const { storage, folder } = useStorage()
  const [url, setUrl] = useState<string | null>(null)
  useEffect(() => {
    if (folder.state !== 'ready' || a.mime === 'application/pdf') return
    let live = true
    let made: string | null = null
    void storage.folder
      .readBinary(attachmentPath(a))
      .then((blob) => {
        if (!live || !blob) return
        made = URL.createObjectURL(blob)
        setUrl(made)
      })
      .catch(() => undefined)
    return () => {
      live = false
      if (made) URL.revokeObjectURL(made)
      setUrl(null)
    }
  }, [a, folder.state, storage])
  return url
}
