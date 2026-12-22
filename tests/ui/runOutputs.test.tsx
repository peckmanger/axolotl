import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { newModule, type Module } from '../../src/domain/modules'
import { newProtocol } from '../../src/domain/protocols'
import { closeRun, newRun, toEntry } from '../../src/domain/runs'
import { toEvent } from '../../src/domain/sampleEvents'
import { toSample } from '../../src/domain/samples'
import { RunOutputsSheet } from '../../src/samples/RunOutputs'
import { LocalCache } from '../../src/storage/cache'
import { FolderStore } from '../../src/storage/folder/folderStore'
import { Storage } from '../../src/storage/storage'
import { StorageProvider } from '../../src/storage/StorageProvider'
import { MemoryRemote } from '../../src/storage/sync/memoryRemote'
import type { Row } from '../../src/storage/kinds'
import { FakeDirHandle, FakeDisk, memoryHandleStore } from '../fakes/fakeFs'
import { quietSync } from '../fakes/quietSync'

// V2.14.0: the sheet that turns what a run made into samples.

let n = 0
const ROOT = 'iCloud/Axolotl'

async function mac() {
  const disk = new FakeDisk()
  disk.mkdir(ROOT)
  const folder = new FolderStore(memoryHandleStore(), { supported: true, picker: async () => new FakeDirHandle(disk, ROOT), newId: () => 'lab' })
  const storage = new Storage(await LocalCache.open(`ui-outputs-${n++}`), folder, new MemoryRemote())
  await folder.connect()
  await quietSync(storage)
  return storage
}

const text = (body: string) => ({ ...newModule('text'), body }) as Module

async function finishedRun(storage: Storage) {
  const v = { ...newProtocol('Midiprep', null), locked: true, modules: [text('Elute {{Tube 1}} and {{Tube 2}} in 50 µL EB.')] }
  const run = closeRun(newRun(v, 'x-1'), 'finished')
  await storage.save('runs', run as unknown as Row)
  return run
}

describe('what came out of the run', () => {
  it('keeps the ticked tube as a numbered sample and leaves the other an intermediate', async () => {
    const storage = await mac()
    const run = await finishedRun(storage)
    const user = userEvent.setup()
    render(
      <StorageProvider storage={storage}>
        <MemoryRouter>
          <RunOutputsSheet experimentId="x-1" projectId={null} runs={[run]} onClose={() => {}} />
        </MemoryRouter>
      </StorageProvider>,
    )
    expect(await screen.findByRole('heading', { name: 'What came out of this run?' })).toBeInTheDocument()
    await user.click(screen.getByLabelText('Keep Tube 1'))
    await user.type(screen.getByLabelText('Name for Tube 1'), 'Midiprep eluate')
    await user.type(screen.getByLabelText('Concentration of Tube 1'), '310')
    expect(screen.getByLabelText('Name for Tube 2')).toBeDisabled()
    await user.click(screen.getByRole('button', { name: 'Keep 1 sample' }))

    await waitFor(async () => expect((await storage.cache.list('samples')).length).toBe(1))
    const sample = toSample((await storage.cache.list('samples'))[0].data)
    expect(sample).toMatchObject({ name: 'Midiprep eluate', made_as: 'Tube 1', from_run: run.id, conc_ng_ul: 310, experiment_ref: 'x-1' })
    expect(sample.number).toBe(1)
    // The run itself remembers both answers, so the sheet never asks twice.
    await waitFor(async () => expect((await storage.cache.list('run_entries')).length).toBe(1))
    const entry = toEntry((await storage.cache.list('run_entries'))[0].data)
    expect(entry.kind).toBe('outputs')
    expect(entry.body).toMatchObject({ dropped: ['Tube 2'] })
    // And the sample carries the line that says where it came from.
    const events = await storage.cache.list('sample_events')
    expect(events).toHaveLength(1)
    expect(toEvent(events[0].data).text).toContain('Made as Tube 1 in Midiprep')
  })
})
