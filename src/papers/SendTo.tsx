import { useState } from 'react'
import { blocksOf, newBlock, withBlocks } from '../domain/experimentBuild'
import { showCode } from '../domain/codes'
import { addToStep, moduleSummary, newModule, stepGroups, type CalloutModule } from '../domain/modules'
import { newNote, noteRow, noteTitle } from '../domain/notes'
import type { PaperMark } from '../domain/paperMarks'
import { shortName, type Paper } from '../domain/papers'
import { experimentRow } from '../domain/projects'
import { inLibrary, nextDraft, versionRow } from '../domain/protocols'
import { useAction } from '../lib/useAction'
import { useNotes } from '../notes/NotesPages'
import { useExperiments, useTemplates } from '../projects/ProjectsPages'
import type { Row } from '../storage/kinds'
import { useStorage } from '../storage/StorageProvider'
import { Dialog } from './Dialog'
import { quoteText } from './share'
import { usePaperSettings } from './usePapers'

// Sends a highlight or a comment to where it is needed: a protocol step, an
// experiment or a note, as plain text with its reference. That text is part
// of the protocol from then on and syncs with it; the paper stays here.

type Where = 'protocol' | 'experiment' | 'note'
const PLACES: { id: Where; label: string }[] = [
  { id: 'protocol', label: 'Protocol step' },
  { id: 'experiment', label: 'Experiment' },
  { id: 'note', label: 'Note' },
]

export function SendTo({ paper, mark, onClose, onSent }: { paper: Paper; mark: PaperMark; onClose: () => void; onSent: (where: { path: string; name: string }) => void }) {
  const { storage } = useStorage()
  const [settings] = usePaperSettings()
  const { busy, error, run } = useAction()
  const [where, setWhere] = useState<Where>('protocol')
  const [id, setId] = useState('')
  const [step, setStep] = useState('')
  const templates = inLibrary(useTemplates()).sort((a, b) => a.latest.name.localeCompare(b.latest.name))
  const experiments = useExperiments().live.filter((x) => !x.signed_at)
  const notes = useNotes().slice().sort((a, b) => b.edited_at.localeCompare(a.edited_at))
  const text = quoteText(paper, mark, settings.style)

  const template = where === 'protocol' ? templates.find((t) => t.templateId === id) : undefined
  const steps = template ? stepGroups(template.latest.modules).filter((s) => s.modules[0].type !== 'day') : []
  const ready = where === 'note' || (where === 'protocol' ? !!template : experiments.some((x) => x.id === id))

  const send = () =>
    run(async () => {
      if (where === 'protocol' && template) {
        const v = template.latest.locked ? nextDraft(template) : template.latest
        const block: CalloutModule = { ...(newModule('callout') as CalloutModule), tone: 'note', body: text }
        const modules = addToStep(v.modules, step || null, block)
        await storage.save('protocol_versions', versionRow({ ...v, modules }))
        onSent({ path: `/protocols/${template.templateId}`, name: template.latest.name })
      } else if (where === 'experiment') {
        const x = experiments.find((x) => x.id === id)!
        await storage.save('experiments', experimentRow({ ...x, ...withBlocks(x, [...blocksOf(x), newBlock('background', { text })]) }))
        onSent({ path: `/experiments/${x.id}`, name: x.name })
      } else if (where === 'note') {
        const n = notes.find((n) => n.id === id)
        const next = n ? { ...n, body: `${n.body.trimEnd()}\n\n${text}`.trimStart(), edited_at: new Date().toISOString() } : newNote({ title: shortName(paper), body: text, category: 'Reading' })
        await storage.save('notes', noteRow(next) as Row)
        onSent({ path: `/notes/${next.id}`, name: noteTitle(next) })
      }
    })

  const pick = (w: Where) => {
    setWhere(w)
    setId('')
    setStep('')
  }
  return (
    <Dialog title="Send to" onClose={onClose} narrow>
      <div className="sendto">
        <blockquote>{text}</blockquote>
        <div className="pviews" role="radiogroup" aria-label="Where to">
          {PLACES.map((p) => (
            <button key={p.id} role="radio" aria-checked={where === p.id} className={where === p.id ? 'on' : ''} onClick={() => pick(p.id)}>
              {p.label}
            </button>
          ))}
        </div>
        <div className="field">
          <label htmlFor="send-what">{where === 'protocol' ? 'Protocol' : where === 'experiment' ? 'Experiment' : 'Note'}</label>
          <select id="send-what" className="input sm" value={id} onChange={(e) => (setId(e.target.value), setStep(''))}>
            <option value="">{where === 'note' ? 'A new note' : 'Choose…'}</option>
            {where === 'protocol' &&
              templates.map((t) => (
                <option key={t.templateId} value={t.templateId}>
                  {t.latest.name}
                </option>
              ))}
            {where === 'experiment' &&
              experiments.map((x) => (
                <option key={x.id} value={x.id}>
                  {`${showCode(x.code)} ${x.name}`}
                </option>
              ))}
            {where === 'note' &&
              notes.map((n) => (
                <option key={n.id} value={n.id}>
                  {noteTitle(n)}
                </option>
              ))}
          </select>
        </div>
        {template && (
          <div className="field">
            <label htmlFor="send-step">Step</label>
            <select id="send-step" className="input sm" value={step} onChange={(e) => setStep(e.target.value)}>
              <option value="">At the end, on its own</option>
              {steps.map((s, i) => (
                <option key={s.key} value={s.key}>
                  {`${i + 1}. ${(s.modules[0].title || moduleSummary(s.modules[0])).slice(0, 60)}`}
                </option>
              ))}
            </select>
            {template.latest.locked && <p className="hint">Version {template.latest.version_no} is locked, so this starts a draft of version {template.latest.version_no + 1}.</p>}
          </div>
        )}
        {where === 'experiment' && <p className="hint">Added as a background block. Signed experiments are not listed.</p>}
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <div className="actions tight">
          <button className="btn primary" disabled={busy || !ready} onClick={() => void send()}>
            Send
          </button>
        </div>
      </div>
    </Dialog>
  )
}
