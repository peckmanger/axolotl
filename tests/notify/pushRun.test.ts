import { runDigest, runTick, STALE_AFTER_MS, type DeviceRow, type JobRow, type PushStore, type Sender } from '../../supabase/functions/_shared/pushRun'
import { DEFAULT_PREFS } from '../../supabase/functions/_shared/schedule'

// What the scheduler's two calls do, with the database and the push services
// faked: which device gets what, and when.

const OWNER = 'owner-1'

function device(over: Partial<DeviceRow> = {}): DeviceRow {
  return {
    id: over.id ?? 'dev-1',
    owner: OWNER,
    timezone: 'Europe/Berlin',
    prefs: { ...DEFAULT_PREFS },
    push_endpoint: 'https://web.push.apple.com/abc',
    push_p256dh: 'p',
    push_auth: 'a',
    last_morning_on: null,
    last_evening_on: null,
    ...over,
  }
}

function store(over: Partial<PushStore> & { devices?: DeviceRow[]; jobs?: JobRow[] } = {}) {
  const claimed: JobRow[] = []
  const marked: { id: string; which: string; day: string }[] = []
  const forgotten: string[] = []
  const base: PushStore = {
    claimDueJobs: async (until) => {
      const due = (over.jobs ?? []).filter((j) => Date.parse(j.fire_at) <= until.getTime() && !claimed.includes(j))
      claimed.push(...due)
      return due
    },
    devicesOf: async () => over.devices ?? [device()],
    tasksDue: async () => [],
    cultures: async () => ({ lines: [], logs: [] }),
    openRuns: async () => [],
    markSent: async (id, which, day) => void marked.push({ id, which, day }),
    forgetSubscription: async (id) => void forgotten.push(id),
    ...over,
  }
  return { store: base, claimed, marked, forgotten }
}

function sender(result: { ok: boolean; gone: boolean } = { ok: true, gone: false }) {
  const sent: { device: string; title: string; body: string; url: string; kind: string; urgency: string }[] = []
  const send: Sender = async (d, m, opts) => {
    sent.push({ device: d.id, title: m.title, body: m.body, url: m.url, kind: m.kind, urgency: opts.urgency })
    return result
  }
  return { send, sent }
}

const job = (over: Partial<JobRow> = {}): JobRow => ({ id: 'job-1', owner: OWNER, fire_at: '2026-12-01T10:00:00Z', title: 'Incubation is done', body: 'PCR of PfHSP70', url: '/runs/r1?step=3', ...over })

describe('timer notifications', () => {
  it('sends each due job to every device that wants timers', async () => {
    const s = store({ jobs: [job()], devices: [device({ id: 'phone' }), device({ id: 'mac' })] })
    const { send, sent } = sender()
    const result = await runTick(s.store, send, new Date('2026-12-01T10:00:01Z'))
    expect(result).toEqual({ jobs: 1, sent: 2 })
    expect(sent.map((x) => x.device)).toEqual(['phone', 'mac'])
    expect(sent[0]).toMatchObject({ title: 'Incubation is done', url: '/runs/r1?step=3', kind: 'timer', urgency: 'high' })
  })

  it('skips a device that has turned timers off, and one with no subscription', async () => {
    const s = store({
      jobs: [job()],
      devices: [device({ id: 'quiet', prefs: { ...DEFAULT_PREFS, timers: false } }), device({ id: 'unsubscribed', push_endpoint: null })],
    })
    const { send, sent } = sender()
    expect(await runTick(s.store, send, new Date('2026-12-01T10:00:01Z'))).toEqual({ jobs: 1, sent: 0 })
    expect(sent).toEqual([])
  })

  it('does not send a timer that rang hours ago', async () => {
    const s = store({ jobs: [job()] })
    const { send, sent } = sender()
    const late = new Date(Date.parse('2026-12-01T10:00:00Z') + STALE_AFTER_MS + 1000)
    expect(await runTick(s.store, send, late)).toEqual({ jobs: 1, sent: 0 })
    expect(sent).toEqual([])
  })

  it('claims jobs, so a second tick does not send them again', async () => {
    const s = store({ jobs: [job()] })
    const { send } = sender()
    await runTick(s.store, send, new Date('2026-12-01T10:00:01Z'))
    expect(await runTick(s.store, send, new Date('2026-12-01T10:00:11Z'))).toEqual({ jobs: 0, sent: 0 })
  })

  it('forgets a subscription the browser has dropped', async () => {
    const s = store({ jobs: [job()] })
    const { send } = sender({ ok: false, gone: true })
    await runTick(s.store, send, new Date('2026-12-01T10:00:01Z'))
    expect(s.forgotten).toEqual(['dev-1'])
  })

  it('a push service that fails does not stop the others', async () => {
    const s = store({ jobs: [job()], devices: [device({ id: 'broken' }), device({ id: 'fine' })] })
    const sent: string[] = []
    const send: Sender = async (d) => {
      if (d.id === 'broken') throw new Error('network')
      sent.push(d.id)
      return { ok: true, gone: false }
    }
    expect(await runTick(s.store, send, new Date('2026-12-01T10:00:01Z'))).toEqual({ jobs: 1, sent: 1 })
    expect(sent).toEqual(['fine'])
  })
})

describe('summaries', () => {
  // 08:00 in Berlin is 07:00 UTC in December.
  const atEightInBerlin = new Date('2026-12-01T07:05:00Z')

  it('sends the morning summary at the device’s own local time', async () => {
    const s = store({ tasksDue: async () => [{ title: 'Order FBS', due: '2026-11-30', done: false }] })
    const { send, sent } = sender()
    const result = await runDigest(s.store, send, atEightInBerlin)
    expect(result).toEqual({ devices: 1, sent: 1 })
    expect(sent[0]).toMatchObject({ kind: 'morning' })
    expect(sent[0].body).toContain('Order FBS')
    expect(s.marked).toEqual([{ id: 'dev-1', which: 'morning', day: '2026-12-01' }])
  })

  it('does not send one twice in a day', async () => {
    const s = store({ devices: [device({ last_morning_on: '2026-12-01' })], tasksDue: async () => [{ title: 'x', due: '2026-12-01', done: false }] })
    const { send, sent } = sender()
    await runDigest(s.store, send, atEightInBerlin)
    expect(sent).toEqual([])
  })

  it('still marks the day when there was nothing to say, so it is not retried all morning', async () => {
    const s = store()
    const { send, sent } = sender()
    await runDigest(s.store, send, atEightInBerlin)
    expect(sent).toEqual([])
    expect(s.marked).toEqual([{ id: 'dev-1', which: 'morning', day: '2026-12-01' }])
  })

  it('includes cultures that need attention', async () => {
    const s = store({
      cultures: async () => ({
        lines: [{ id: 'l1', name: '3D7', status: 'active', thawed_on: '2026-11-20', blood_every_days: 4, medium_every_days: 2, blood_expires_on: null, medium_expires_on: null }],
        logs: [{ line_id: 'l1', kind: 'split', at: '2026-11-25T09:00:00Z' }],
      }),
    })
    const { send, sent } = sender()
    await runDigest(s.store, send, atEightInBerlin)
    expect(sent[0].body).toContain('3D7: blood overdue since 2026-11-29')
    expect(sent[0].url).toBe('/cultures')
  })

  it('reads each owner’s to-dos once, however many devices they have', async () => {
    let reads = 0
    const s = store({
      devices: [device({ id: 'phone' }), device({ id: 'mac' })],
      tasksDue: async () => {
        reads++
        return [{ title: 'Order FBS', due: '2026-12-01', done: false }]
      },
    })
    const { send, sent } = sender()
    await runDigest(s.store, send, atEightInBerlin)
    expect(sent).toHaveLength(2)
    expect(reads).toBe(1)
  })

  it('checks in the evening for runs left open', async () => {
    const s = store({ openRuns: async () => [{ name: 'PCR of PfHSP70', status: 'running', started_at: '2026-12-01T09:00:00Z' }] })
    const { send, sent } = sender()
    await runDigest(s.store, send, new Date('2026-12-01T19:10:00Z')) // 20:10 in Berlin
    expect(sent[0]).toMatchObject({ kind: 'evening', title: 'A run is still open' })
    expect(s.marked).toEqual([{ id: 'dev-1', which: 'evening', day: '2026-12-01' }])
  })

  it('sends nothing to a device at the wrong hour', async () => {
    const s = store({ tasksDue: async () => [{ title: 'x', due: '2026-12-01', done: false }], openRuns: async () => [{ name: 'r', status: 'running', started_at: '2026-12-01T09:00:00Z' }] })
    const { send, sent } = sender()
    await runDigest(s.store, send, new Date('2026-12-01T14:00:00Z'))
    expect(sent).toEqual([])
    expect(s.marked).toEqual([])
  })
})
