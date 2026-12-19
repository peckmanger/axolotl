import { as, freshDb, USER_A, USER_B, type Db } from './pg'

// The rules for notifications and cultures, enforced in Postgres: each user
// sees only their own devices, a device's send history is the server's to
// write, and a stored push endpoint can only ever be an https address.

const A2 = { user: USER_A, aal: 'aal2' as const }
const B2 = { user: USER_B, aal: 'aal2' as const }
const A1 = { user: USER_A, aal: 'aal1' as const }
const uuid = () => crypto.randomUUID()

let db: Db
beforeAll(async () => {
  db = await freshDb()
})
beforeEach(async () => {
  await db.exec('truncate devices, push_jobs, culture_log, culture_lines cascade')
})

const q = (sql: string, params: unknown[] = []) => db.query<Record<string, unknown>>(sql, params)

const addDevice = (who = A2, id = uuid(), name = 'iPhone') =>
  as(db, who, () => q(`insert into devices (id, name, platform, timezone, prefs) values ($1, $2, 'ios', 'Europe/Berlin', '{"timers":true}')`, [id, name])).then(() => id)

describe('devices', () => {
  it('each user sees only their own', async () => {
    await addDevice(A2, uuid(), 'A phone')
    await addDevice(B2, uuid(), 'B phone')
    expect((await as(db, A2, () => q('select name from devices'))).rows).toEqual([{ name: 'A phone' }])
    expect((await as(db, B2, () => q('select name from devices'))).rows).toEqual([{ name: 'B phone' }])
  })

  it('needs a verified second factor, like every other table', async () => {
    await expect(as(db, A1, () => q(`insert into devices (id, name) values ($1, 'x')`, [uuid()]))).rejects.toThrow()
  })

  it('a device can be removed for good: it is a device, not a record of work', async () => {
    const id = await addDevice()
    await as(db, A2, () => q('delete from devices where id = $1', [id]))
    expect((await as(db, A2, () => q('select count(*) from devices'))).rows[0]).toEqual({ count: 0 })
  })

  it('only ever stores an https push endpoint', async () => {
    const id = await addDevice()
    await expect(as(db, A2, () => q(`update devices set push_endpoint = 'http://evil.test/x' where id = $1`, [id]))).rejects.toThrow(/devices_push_endpoint_check/)
    await as(db, A2, () => q(`update devices set push_endpoint = 'https://web.push.apple.com/abc' where id = $1`, [id]))
  })

  it('the day a summary was last sent is the server’s to write, not the app’s', async () => {
    const id = await addDevice()
    await expect(as(db, A2, () => q(`update devices set last_morning_on = current_date where id = $1`, [id]))).rejects.toThrow(/permission denied|column "last_morning_on"/)
    // The push function (service_role) may.
    await as(db, { user: USER_A, role: 'service_role' }, () => q(`update devices set last_morning_on = current_date where id = $1`, [id]))
  })

  it('cannot be moved to another user', async () => {
    const id = await addDevice()
    await as(db, A2, () => q(`update devices set owner = $2 where id = $1`, [id, USER_B]).catch(() => undefined))
    expect((await as(db, B2, () => q('select count(*) from devices'))).rows[0]).toEqual({ count: 0 })
  })

  it('keeps the name and the time zone to a sensible length', async () => {
    await expect(as(db, A2, () => q(`insert into devices (id, name) values ($1, $2)`, [uuid(), 'x'.repeat(81)]))).rejects.toThrow(/name_check/)
  })
})

describe('timer jobs', () => {
  const addJob = (who = A2, id = uuid(), fire = '2026-12-01T10:00:00Z') =>
    as(db, who, () => q(`insert into push_jobs (id, fire_at, title, body, url) values ($1, $2, 'Timer', '', '/runs/r1?step=3')`, [id, fire])).then(() => id)

  it('belongs to its owner alone', async () => {
    await addJob(A2)
    expect((await as(db, B2, () => q('select count(*) from push_jobs'))).rows[0]).toEqual({ count: 0 })
  })

  it('refuses a url that is not an in-app path', async () => {
    await expect(as(db, A2, () => q(`insert into push_jobs (id, fire_at, title, url) values ($1, now(), 'T', 'https://evil.test')`, [uuid()]))).rejects.toThrow(/url_check/)
    await expect(as(db, A2, () => q(`insert into push_jobs (id, fire_at, title, url) values ($1, now(), 'T', '/runs/<script>')`, [uuid()]))).rejects.toThrow(/url_check/)
  })

  it('the app cannot mark a job sent, so it can never silence one', async () => {
    const id = await addJob()
    await expect(as(db, A2, () => q(`update push_jobs set sent_at = now() where id = $1`, [id]))).rejects.toThrow(/permission denied|column "sent_at"/)
    // It can cancel one, which is what stopping a timer does.
    await as(db, A2, () => q(`update push_jobs set cancelled = true where id = $1`, [id]))
  })

  it('moving the end time makes it due again, even if it had been sent', async () => {
    const id = await addJob()
    await as(db, { user: USER_A, role: 'service_role' }, () => q(`update push_jobs set sent_at = now() where id = $1`, [id]))
    await as(db, A2, () => q(`update push_jobs set fire_at = now() + interval '10 minutes' where id = $1`, [id]))
    expect((await as(db, A2, () => q('select sent_at from push_jobs where id = $1', [id]))).rows[0]).toEqual({ sent_at: null })
  })
})

describe('cultures', () => {
  const addLine = (who = A2, id = uuid(), name = '3D7') =>
    as(db, who, () => q(`insert into culture_lines (id, name, thawed_on, blood_every_days) values ($1, $2, '2026-11-20', 4)`, [id, name])).then(() => id)

  it('lines and their log belong to their owner alone', async () => {
    const id = await addLine(A2)
    await as(db, A2, () => q(`insert into culture_log (id, line_id, at, kind, parasitaemia) values ($1, $2, now(), 'count', 0.5)`, [uuid(), id]))
    expect((await as(db, A2, () => q('select count(*) from culture_log'))).rows[0]).toEqual({ count: 1 })
    expect((await as(db, B2, () => q('select count(*) from culture_log'))).rows[0]).toEqual({ count: 0 })
  })

  it('refuses a count that is not a percentage, and an unknown kind of entry', async () => {
    const id = await addLine()
    await expect(as(db, A2, () => q(`insert into culture_log (id, line_id, at, kind, parasitaemia) values ($1, $2, now(), 'count', 120)`, [uuid(), id]))).rejects.toThrow(/parasitaemia_check/)
    await expect(as(db, A2, () => q(`insert into culture_log (id, line_id, at, kind) values ($1, $2, now(), 'vibes')`, [uuid(), id]))).rejects.toThrow(/kind_check/)
  })

  it('cannot log against someone else’s line', async () => {
    const mine = await addLine(A2)
    await expect(as(db, B2, () => q(`insert into culture_log (id, line_id, at, kind) values ($1, $2, now(), 'note')`, [uuid(), mine]))).rejects.toThrow()
  })

  it('is retired with deleted_at; only its owner can take it out of the cloud (offloading)', async () => {
    const id = await addLine()
    await as(db, A2, () => q(`update culture_lines set deleted_at = now() where id = $1`, [id]))
    expect((await as(db, B2, () => q('delete from culture_lines where id = $1', [id]))).affectedRows).toBe(0)
    expect((await as(db, A2, () => q('delete from culture_lines where id = $1', [id]))).affectedRows).toBe(1)
  })

  it('only knows the three states a line can be in', async () => {
    await expect(as(db, A2, () => q(`insert into culture_lines (id, name, status) values ($1, 'x', 'thriving')`, [uuid()]))).rejects.toThrow(/status_check/)
  })

  it('keeps a maximum count and a lab item number, within bounds', async () => {
    const id = await addLine()
    await as(db, A2, () => q(`update culture_lines set max_parasitaemia = 5, lab_item_no = 'PF-0421', status = 'frozen' where id = $1`, [id]))
    await expect(as(db, A2, () => q(`update culture_lines set max_parasitaemia = 150 where id = $1`, [id]))).rejects.toThrow(/max_parasitaemia_check/)
  })
})

// V2.0.1: turning notifications on failed on the iPhone with "permission
// denied for table devices". The API turned the save into an upsert, which
// asks to update the id column too, and nobody may update a device's id.
describe('saving a device the way the app does', () => {
  it('an upsert that sets every column is refused, which was the bug', async () => {
    const id = uuid()
    await expect(
      as(db, A2, () =>
        q(`insert into devices (id, name) values ($1, 'iPhone') on conflict (id) do update set id = excluded.id, name = excluded.name`, [id]),
      ),
    ).rejects.toThrow(/permission denied/)
  })

  it('update first, insert when nothing was there, works for a new and a known device', async () => {
    const id = uuid()
    const save = async (name: string) => {
      const n = await as(db, A2, () => q(`update devices set name = $2, last_seen_at = now() where id = $1 returning id`, [id, name]))
      if (!n.rows.length) await as(db, A2, () => q(`insert into devices (id, name, platform, timezone, prefs) values ($1, $2, 'ios', 'Europe/Berlin', '{}')`, [id, name]))
    }
    await save('iPhone')
    await save('Paul’s iPhone')
    expect((await as(db, A2, () => q('select name from devices'))).rows).toEqual([{ name: 'Paul’s iPhone' }])
  })

  it('push jobs save the same way', async () => {
    const id = uuid()
    await expect(
      as(db, A2, () => q(`insert into push_jobs (id, fire_at, title) values ($1, now(), 'x') on conflict (id) do update set id = excluded.id, title = excluded.title`, [id])),
    ).rejects.toThrow(/permission denied/)
    await as(db, A2, () => q(`insert into push_jobs (id, fire_at, title) values ($1, now(), 'Timer')`, [id]))
    await as(db, A2, () => q(`update push_jobs set cancelled = true where id = $1`, [id]))
    expect((await as(db, A2, () => q('select cancelled from push_jobs'))).rows).toEqual([{ cancelled: true }])
  })
})
