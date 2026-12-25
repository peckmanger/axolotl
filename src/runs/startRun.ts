import { COMPUTER } from '../lib/platform'
import { experimentCalcEntries, newRun } from '../domain/runs'
import { experimentRow, type Experiment } from '../domain/projects'
import type { ProtocolVersion } from '../domain/protocols'
import type { Row } from '../storage/kinds'
import type { Storage } from '../storage/storage'
import { linkMiceOf } from '../mice/linkMice'

/**
 * Starts a run with a frozen copy of a locked version. On the Mac the
 * experiment is also marked running (the phone can't edit experiments).
 */
export async function startRun(storage: Storage, v: ProtocolVersion, experiment: Experiment | null, canAuthor: boolean) {
  const run = newRun(v, experiment?.id ?? null, { device: storage.role === 'master' ? COMPUTER : 'Phone' })
  await storage.save('runs', run as unknown as Row)
  // Calculations changed for this experiment go into the run's own record.
  for (const e of experimentCalcEntries(run, experiment?.settings.calcs ?? [])) await storage.save('run_entries', e as unknown as Row)
  if (canAuthor && experiment && !experiment.signed_at && experiment.status === 'planned') await storage.save('experiments', experimentRow({ ...experiment, status: 'running' }))
  // A protocol with a Mice element puts its animals on the study here: the
  // link to the experiment, the study group, and day 0 for the counts and the
  // tail bleeds. Failing to write a mouse must not stop the run.
  try {
    await linkMiceOf(storage, v, experiment ? { id: experiment.id, name: experiment.name } : null)
  } catch {
    // The experiment page can link them by hand.
  }
  return run
}
