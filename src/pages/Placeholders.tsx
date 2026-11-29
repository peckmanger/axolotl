import { useRecords, useStorage } from '../storage/StorageProvider'
import { Empty, PageHead } from './Page'

export function ProtocolsPage() {
  const { storage } = useStorage()
  const versions = useRecords('protocol_versions')
  return (
    <>
      <PageHead crumb="Protocols" title="Protocols" />
      <div className="page">
        {versions.length === 0 ? (
          <Empty title="No protocols yet">
            {storage.role === 'master'
              ? 'Protocols live as files in your folder under protocols/. The builder comes next.'
              : 'Locked protocols published from your Mac appear here, ready to run offline.'}
          </Empty>
        ) : (
          <section className="section rule-top">
            {versions.map((v) => (
              <div className="row" key={v.id}>
                <b>v{String(v.data.version_no)}</b>
                <span className="grow">{String(v.data.name)}</span>
                <span className={`tag ${v.data.locked ? 'ok' : 'idle'}`}>{v.data.locked ? 'Locked' : 'Draft'}</span>
              </div>
            ))}
          </section>
        )}
      </div>
    </>
  )
}

export function LabBookPage() {
  const runs = useRecords('runs')
  return (
    <>
      <PageHead crumb="Lab book" title="Runs" />
      <div className="page">
        {runs.length === 0 ? (
          <Empty title="No runs yet">Runs you start on the phone are saved here and written into the folder on your Mac as part of the lab book.</Empty>
        ) : (
          <section className="section rule-top">
            {runs.map((r) => (
              <div className="row" key={r.id}>
                <span className="grow">{String((r.data.protocol_snapshot as { name?: string })?.name ?? r.id)}</span>
                <span className="tag">{String(r.data.status)}</span>
              </div>
            ))}
          </section>
        )}
      </div>
    </>
  )
}

export function PlanPage() {
  return (
    <>
      <PageHead crumb="Plan" title="Calendar & to-dos" />
      <div className="page">
        <Empty title="Coming in phase 2">Day and week views with project colours, recurring events and reminders.</Empty>
      </div>
    </>
  )
}

const CALCS = ['Molarity', 'Dilution', '% solution', 'Agarose gel', 'RCF ↔ RPM', 'SDS-PAGE', 'PCR mix', 'Gibson']

export function CalcPage() {
  return (
    <>
      <PageHead crumb="Calculators" title="Calculators" />
      <div className="page">
        <div className="calc-grid">
          {CALCS.map((c) => (
            <span key={c}>
              {c}
              <span className="tag idle">Soon</span>
            </span>
          ))}
        </div>
      </div>
    </>
  )
}
