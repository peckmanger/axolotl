import { useEffect, useRef } from 'react'
import { isNewCode, upgradeCode } from '../domain/codes'
import { experimentRow, projectRow, toExperiment, toProject } from '../domain/projects'
import { useCanAuthor, useRecords, useStorage } from '../storage/StorageProvider'

// A lab book written under the old numbering (1, 1.2, 1.2-3) is renumbered
// once, on the Mac, into the padded form. Nothing points at a code — runs and
// calendar entries hold ids — so this changes how a number reads and nothing
// else.
//
// It runs once and records that it has: the flag lives in the local cache, so
// a second device checks for itself and finds nothing left to do.

const FLAG = 'codes:padded'

export function Renumber() {
  const { storage } = useStorage()
  const { canAuthor } = useCanAuthor()
  const projects = useRecords('projects', { includeDeleted: true })
  const experiments = useRecords('experiments', { includeDeleted: true })
  const ran = useRef(false)

  useEffect(() => {
    if (!canAuthor || ran.current) return
    const old = [
      ...projects.map((r) => ({ kind: 'project' as const, data: r.data })),
      ...experiments.map((r) => ({ kind: 'experiment' as const, data: r.data })),
    ].filter((r) => !isNewCode(String(r.data.code ?? '')))
    if (!old.length) return
    ran.current = true
    void (async () => {
      if (await storage.cache.getMeta<boolean>(FLAG)) return
      for (const r of old) {
        const code = upgradeCode(String(r.data.code ?? ''), r.kind)
        if (r.kind === 'project') await storage.save('projects', projectRow({ ...toProject(r.data), code }))
        else await storage.save('experiments', experimentRow({ ...toExperiment(r.data), code }))
      }
      await storage.cache.setMeta(FLAG, true)
    })()
  }, [canAuthor, projects, experiments, storage])

  return null
}
