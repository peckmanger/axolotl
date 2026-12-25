import { useSyncExternalStore } from 'react'

// The settings behind Backup and security (V2.30.0), kept on this device:
// whether this device syncs at all, how often a backup is asked for, and what
// the cloud allowance is, so the quota bar means something.

export interface BackupSettings {
  /** Stop sending and fetching on this device. Local, because it is about this device. */
  syncPaused: boolean
  /** Ask for a backup when the last one is this old. */
  everyDays: number
  /** The cloud's whole allowance, in MB (Supabase's free plan gives 500). */
  cloudMb: number
  /** Put the PDFs of the paper library in the zip. They are most of its size (V2.31.0). */
  paperPdfs: boolean
}

export const BACKUP_SETTINGS_DEFAULTS: BackupSettings = { syncPaused: false, everyDays: 30, cloudMb: 500, paperPdfs: true }

const KEY = 'axolotl:backup'
const listeners = new Set<() => void>()
let cached: BackupSettings | null = null

export function backupSettings(): BackupSettings {
  if (cached) return cached
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<BackupSettings>
    cached = {
      syncPaused: saved.syncPaused === true,
      everyDays: Number.isFinite(Number(saved.everyDays)) ? Math.min(Math.max(Math.round(Number(saved.everyDays)), 1), 365) : 30,
      cloudMb: Number.isFinite(Number(saved.cloudMb)) ? Math.min(Math.max(Number(saved.cloudMb), 1), 1_000_000) : 500,
      paperPdfs: saved.paperPdfs ?? true,
    }
  } catch {
    cached = { ...BACKUP_SETTINGS_DEFAULTS }
  }
  return cached
}

export function setBackupSettings(patch: Partial<BackupSettings>) {
  cached = { ...backupSettings(), ...patch }
  try {
    localStorage.setItem(KEY, JSON.stringify(cached))
  } catch {
    // private window: this visit only
  }
  listeners.forEach((l) => l())
}

export function useBackupSettings(): BackupSettings {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l)
      return () => {
        listeners.delete(l)
      }
    },
    backupSettings,
    backupSettings,
  )
}

/** For tests. */
export function clearBackupCacheForTests() {
  cached = null
}
