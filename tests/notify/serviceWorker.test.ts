import { readFileSync } from 'node:fs'
import { join } from 'node:path'

// public/push-sw.js runs inside the service worker, where no test can reach
// it, so it is loaded here into a stand-in worker scope and its two
// listeners are called as the browser would call them.

type Listener = (event: Record<string, unknown>) => void

interface ShownNotification {
  title: string
  options: Record<string, unknown>
}

function workerScope() {
  const listeners = new Map<string, Listener>()
  const shown: ShownNotification[] = []
  const badges: number[] = []
  const focused: string[] = []
  const opened: string[] = []
  const posted: unknown[] = []
  const waits: unknown[] = []
  const clients = [{ url: 'https://peckmanger.github.io/axolotl/plan', focus: async () => void focused.push('win'), postMessage: (m: unknown) => posted.push(m) }]

  const self = {
    addEventListener: (type: string, fn: Listener) => listeners.set(type, fn),
    registration: {
      scope: 'https://peckmanger.github.io/axolotl/',
      showNotification: async (title: string, options: Record<string, unknown>) => void shown.push({ title, options }),
      getNotifications: async () => shown,
    },
    navigator: { setAppBadge: async (n: number) => void badges.push(n) },
    clients: {
      matchAll: async () => clients,
      openWindow: async (url: string) => void opened.push(url),
    },
  }

  const code = readFileSync(join(__dirname, '../../public/push-sw.js'), 'utf8')
  new Function('self', code)(self)

  const fire = async (type: string, event: Record<string, unknown>) => {
    listeners.get(type)!({ ...event, waitUntil: (p: unknown) => waits.push(p) })
    await Promise.all(waits.map((p) => Promise.resolve(p)))
    waits.length = 0
  }
  return { fire, shown, badges, focused, opened, posted, clients }
}

describe('the service worker', () => {
  it('shows the notification the server sent, and badges the icon', async () => {
    const w = workerScope()
    await w.fire('push', { data: { json: () => ({ kind: 'timer', title: 'Incubation is done', body: 'PCR of PfHSP70', url: '/runs/r1?step=3', tag: 'job-1' }) } })
    expect(w.shown).toHaveLength(1)
    expect(w.shown[0].title).toBe('Incubation is done')
    expect(w.shown[0].options).toMatchObject({
      body: 'PCR of PfHSP70',
      tag: 'job-1',
      renotify: true,
      requireInteraction: true,
      icon: 'https://peckmanger.github.io/axolotl/icons/icon-192.png',
      data: { url: '/runs/r1?step=3' },
    })
    expect(w.badges).toEqual([1])
  })

  it('shows something whatever arrives: iOS drops the subscription if a push shows nothing', async () => {
    const w = workerScope()
    await w.fire('push', {
      data: {
        json: () => {
          throw new Error('not JSON')
        },
        text: () => 'something went wrong upstream',
      },
    })
    expect(w.shown[0]).toMatchObject({ title: 'Axolotl', options: { body: 'something went wrong upstream' } })
    const empty = workerScope()
    await empty.fire('push', {})
    expect(empty.shown[0].title).toBe('Axolotl')
  })

  it('never follows a url from the message to another site', async () => {
    const w = workerScope()
    await w.fire('push', { data: { json: () => ({ title: 'Hi', url: 'https://evil.test/steal' }) } })
    expect(w.shown[0].options.data).toEqual({ url: '/' })
  })

  it('a summary replaces the last one rather than piling up, and does not demand attention', async () => {
    const w = workerScope()
    await w.fire('push', { data: { json: () => ({ kind: 'morning', title: 'Today: to-dos', body: '2 to-dos', url: '/', tag: 'morning-2026-12-01' }) } })
    expect(w.shown[0].options).toMatchObject({ tag: 'morning-2026-12-01', renotify: false, requireInteraction: false })
  })

  it('a tap goes to the right page in the window that is already open', async () => {
    const w = workerScope()
    let closed = false
    await w.fire('notificationclick', { notification: { close: () => (closed = true), data: { url: '/runs/r1?step=3' } } })
    expect(closed).toBe(true)
    expect(w.focused).toEqual(['win'])
    expect(w.posted).toEqual([{ type: 'axolotl:navigate', url: '/runs/r1?step=3' }])
    expect(w.opened).toEqual([])
  })

  it('opens a window at the full address when none is open', async () => {
    const w = workerScope()
    w.clients.length = 0
    await w.fire('notificationclick', { notification: { close: () => undefined, data: { url: '/cultures' } } })
    expect(w.opened).toEqual(['https://peckmanger.github.io/axolotl/cultures'])
  })
})
