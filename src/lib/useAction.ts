import { COMPUTER } from './platform'
import { useCallback, useState } from 'react'
import { FolderUnavailableError } from '../storage/folder/folderStore'
import { DemoReadOnlyError, ReadOnlyOnThisDeviceError } from '../storage/storage'

/** Plain-language text for errors from saving. */
export function errorText(e: unknown): string {
  if (e instanceof DemoReadOnlyError) return 'This is the Axolotl demo, so nothing is saved. Everything else works: open it, read it, try the calculators.'
  if (e instanceof FolderUnavailableError) return 'Your lab book folder is not connected, so nothing was saved. Reconnect it in Settings → Storage.'
  if (e instanceof ReadOnlyOnThisDeviceError) return `This is edited on the ${COMPUTER}.`
  return e instanceof Error ? e.message : String(e)
}

/** Runs an async action with a busy flag and a readable error. */
export function useAction() {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const run = useCallback(async <T,>(fn: () => Promise<T>): Promise<T | undefined> => {
    setBusy(true)
    setError(null)
    try {
      return await fn()
    } catch (e) {
      setError(errorText(e))
      return undefined
    } finally {
      setBusy(false)
    }
  }, [])
  return { busy, error, setError, run }
}
