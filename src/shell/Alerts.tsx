import { useMemo } from 'react'
import { NavLink } from 'react-router-dom'
import { alertsFor, worstLevel, type Alert } from '../domain/alerts'
import { useCultures } from '../cultures/useCultures'
import { localToday, toLot, toReagent } from '../domain/reagents'
import { toTask } from '../domain/tasks'
import { useWorkingHours } from '../lib/workingHoursStore'
import { useRecords, useStorage } from '../storage/StorageProvider'
import { useStorageUnits } from '../samples/useSamples'

// V2.9.0: the alert area, the strip above the sync line. What the app has
// noticed and you have not — a lot past its date, a culture that needed
// splitting yesterday, a change it could not send.

export function useAlerts(): Alert[] {
  const { storage, folder, sync, online } = useStorage()
  const { lines, logs } = useCultures()
  const reagentRecords = useRecords('reagents')
  const lotRecords = useRecords('reagent_lots')
  const taskRecords = useRecords('tasks')
  const { samples } = useStorageUnits()
  const hours = useWorkingHours()
  const today = localToday()
  const folderMissing = storage.role === 'master' && !storage.readOnly && folder.state !== 'ready'
  const held = storage.held?.items.length ?? 0
  return useMemo(
    () =>
      alertsFor({
        today,
        reagents: reagentRecords.map((r) => toReagent(r.data)),
        lots: lotRecords.map((r) => toLot(r.data)),
        lines,
        logs,
        tasks: taskRecords.map((r) => toTask(r.data)),
        samples,
        hours,
        sync: { error: sync.state === 'error', offline: !online || sync.state === 'offline', pending: sync.pending },
        folderMissing,
        held,
      }),
    [today, reagentRecords, lotRecords, lines, logs, taskRecords, samples, hours, sync.state, sync.pending, online, folderMissing, held],
  )
}

/** The list itself. Hidden entirely when there is nothing to say. */
export function Alerts() {
  const alerts = useAlerts()
  const worst = worstLevel(alerts)
  if (!alerts.length) return null
  return (
    <div className="alerts" role="status" aria-label={`${alerts.length} ${alerts.length === 1 ? 'alert' : 'alerts'}`}>
      <div className="navlbl alerts-head">
        Needs you
        <span className={`alerts-count ${worst}`}>{alerts.length}</span>
      </div>
      {alerts.map((a) => (
        <NavLink key={a.id} to={a.to} className={`alert ${a.level}`}>
          <span className="alert-dot" aria-hidden="true" />
          <span className="grow">{a.text}</span>
        </NavLink>
      ))}
    </div>
  )
}
