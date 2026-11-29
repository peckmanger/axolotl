import { useRecords } from '../storage/StorageProvider'
import { Empty, PageHead } from './Page'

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
