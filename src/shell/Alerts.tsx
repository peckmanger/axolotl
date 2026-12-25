import { useEffect, useMemo, useState } from 'react'
import { NavLink } from 'react-router-dom'
import { alertsFor, withoutCleared, worstLevel, type Alert } from '../domain/alerts'
import { backupDue, backupReminder, LAST_BACKUP_KEY } from '../domain/backup'
import { useBackupSettings } from '../lib/backupStore'
import { forgetPassed, useClearedAlerts } from '../lib/clearedAlerts'
import { useCultures } from '../cultures/useCultures'
import { localToday, toLot, toReagent } from '../domain/reagents'
import { toTask } from '../domain/tasks'
import { useWorkingHours } from '../lib/workingHoursStore'
import { useRecords, useStorage } from '../storage/StorageProvider'
import { useWaiting } from '../lab/useLab'
import { useAskedToWitness } from '../sharing/useShares'
import { useOffers } from '../sharing/SharedPage'
import { useStorageUnits } from '../samples/useSamples'
import { useMouseHouse } from '../mice/useMice'
import { useMouseRules } from '../lib/mouseStore'
import { isAlone, miceIn } from '../domain/mice'
import { bleedDue, endpointState, readingsOf } from '../domain/miceWatch'
import { useMouseReadings } from '../mice/useMice'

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
  const { cages, mice } = useMouseHouse()
  const mouseRules = useMouseRules()
  const lonely = cages.filter((c) => isAlone(mice, c.id, mouseRules)).map((c) => ({ cage: c, mouse: miceIn(mice, c.id)[0] }))
  const readings = useMouseReadings()
  const hours = useWorkingHours()
  const today = localToday()
  const folderMissing = storage.role === 'master' && !storage.readOnly && folder.state !== 'ready'
  // When the last backup was, read again whenever one is made, so the line
  // goes the moment the backup is done.
  const { everyDays } = useBackupSettings()
  const [lastBackup, setLastBackup] = useState<string | null | undefined>(undefined)
  useEffect(() => {
    let live = true
    const read = () => void storage.cache.getMeta<string>(LAST_BACKUP_KEY).then((v) => live && setLastBackup(v ?? null))
    read()
    const stop = storage.cache.subscribeMeta((key) => {
      if (key === LAST_BACKUP_KEY) read()
    })
    return () => {
      live = false
      stop()
    }
  }, [storage])
  // The demo site and the phone are not where a backup is made.
  const backup = lastBackup === undefined || storage.readOnly || storage.role !== 'master' ? undefined : { ...backupDue(lastBackup, sync.pending ?? 0, new Date(), everyDays), about: backupReminder(lastBackup, new Date(), everyDays) }
  const waiting = useWaiting()
  const offers = useOffers()
  const witness = useAskedToWitness()
  const held = storage.held?.items.length ?? 0
  // The two Mouse House lines that are about an animal rather than a cage.
  const atEndpoint = useMemo(() => {
    if (!mouseRules.warnEndpoint) return []
    const now = new Date()
    return mice.flatMap((m) => {
      const end = endpointState(m, readingsOf(readings, m.id), mouseRules, now)
      return end.state === 'over' && end.value !== null ? [{ mouse: m, value: end.value, endpoint: end.endpoint }] : []
    })
  }, [mice, readings, mouseRules])
  const bleedOverdue = useMemo(
    () =>
      mice.flatMap((m) => {
        const due = bleedDue(m, readings, mouseRules, today)
        return due && due.overdueDays > 0 ? [{ mouse: m, days: due.overdueDays }] : []
      }),
    [mice, readings, mouseRules, today],
  )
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
        lonely,
        atEndpoint,
        bleedOverdue,
        hours,
        sync: { error: sync.state === 'error', offline: !online || sync.state === 'offline', pending: sync.pending },
        folderMissing,
        held,
        backup,
        waiting,
        offers,
        witness,
      }),
    [today, reagentRecords, lotRecords, lines, logs, taskRecords, samples, cages, mice, mouseRules, atEndpoint, bleedOverdue, hours, sync.state, sync.pending, online, folderMissing, held, backup, waiting, offers, witness],
  )
}

/** The list itself. Hidden entirely when there is nothing to say. */
export function Alerts() {
  const all = useAlerts()
  const cleared = useClearedAlerts()
  const alerts = withoutCleared(all, cleared)
  useEffect(() => forgetPassed(new Set(all.flatMap((a) => a.about))), [all])
  const worst = worstLevel(alerts)
  if (!alerts.length) return null
  return (
    <div className="alerts" role="status" aria-label={`${alerts.length} ${alerts.length === 1 ? 'alert' : 'alerts'}`}>
      <div className="navlbl alerts-head">
        Needs you
        <span className={`alerts-count ${worst}`}>{alerts.length}</span>
      </div>
      {alerts.map((a) => (
        <NavLink key={a.id} to={a.to} className={`alert ${a.level}`} data-alert={JSON.stringify({ about: a.about, passing: a.passing })}>
          <span className="alert-dot" aria-hidden="true" />
          <span className="grow">{a.text}</span>
        </NavLink>
      ))}
    </div>
  )
}
