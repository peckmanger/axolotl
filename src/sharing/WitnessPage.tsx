import { useEffect, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { showCode, toExperiment, toProject } from '../domain/projects'
import { toEntry, toRun } from '../domain/runs'
import { experimentDoc } from '../export/document'
import { toPrintHtml } from '../export/render'
import { useAction } from '../lib/useAction'
import { Empty, PageHead } from '../pages/Page'
import { useStorage } from '../storage/StorageProvider'
import { usePeople, useTogether } from './useShares'

type Raw = Record<string, unknown>
interface Record_ {
  experiment: Raw
  project: Raw | null
  runs: Raw[]
  entries: Raw[]
}

/** Reading a signed experiment somebody asks you to witness, and signing it (V2.35.0). */
export function WitnessPage() {
  const { id = '' } = useParams()
  const { storage } = useStorage()
  const navigate = useNavigate()
  const asked = useTogether()?.asked_of_me.find((w) => w.id === id)
  const { person } = usePeople()
  const { busy, error, setError, run } = useAction()
  const [record, setRecord] = useState<Record_ | null | undefined>(undefined)
  const remote = storage.shares?.remote

  useEffect(() => {
    let live = true
    if (!remote) return setRecord(null)
    remote.call<Record_ | null>('witness_record', { p_id: id }).then(
      (r) => live && setRecord(r),
      () => live && (setRecord(null), setError('This page needs a connection.')),
    )
    return () => {
      live = false
    }
  }, [remote, id, setError])

  if (!record)
    return (
      <>
        <PageHead crumb="People" title="Witness" />
        <div className="page">
          {record === null && <Empty title={error ?? 'This does not wait for your signature'}>{error ? 'Try again when you are online.' : 'You may have answered already, or the question was taken back.'}</Empty>}
        </div>
      </>
    )

  const x = toExperiment(record.experiment)
  const owner = person(asked?.person ?? String(record.experiment.owner)).name
  const doc = experimentDoc({
    experiment: x,
    project: record.project && toProject(record.project),
    runs: record.runs.map((r) => ({ run: toRun(r), entries: record.entries.filter((e) => e.run_id === r.id).map(toEntry) })),
  })
  const answer = (sign: boolean) => {
    if (sign && !confirm(`Sign ${x.name} as a witness?\n\nYour name and the time are added to ${owner}’s record, and stay there.`)) return
    void run(async () => {
      await storage.shares!.answerWitness(id, sign)
      navigate('/shared')
    })
  }
  return (
    <>
      <PageHead
        crumb={`${owner} asks you to witness`}
        title={`${showCode(x.code)} ${x.name}`}
        actions={
          <span className="actions tight" style={{ paddingTop: 0 }}>
            <button type="button" className="btn" disabled={busy} onClick={() => answer(false)}>
              Decline
            </button>
            <button type="button" className="btn primary" disabled={busy} onClick={() => answer(true)}>
              Sign as witness
            </button>
          </span>
        }
      />
      <div className="page witness-page">
        <p className="hint">Signing says that you have read this record and understood it. Best done by somebody who did not take part. Attached files are on {owner}’s computer and not shown here.</p>
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <iframe className="print-preview" title={`The record of ${x.name}`} sandbox="" srcDoc={toPrintHtml(doc)} />
      </div>
    </>
  )
}
