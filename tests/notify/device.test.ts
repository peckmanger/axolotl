import { detectOs, isMod, shortcut, wordsFor } from '../../src/lib/platform'
import { defaultName, defaultPrefs, loadPrefs, pushSupport, savePrefs } from '../../src/notify/device'
import { planJobs } from '../../src/notify/timerJobs'

// Windows and the Mac, and the per-device notification choices.

describe('which computer this is', () => {
  const nav = (userAgent: string, platform?: string, maxTouchPoints = 0) => ({ userAgent, platform, maxTouchPoints })

  it('tells Windows, the Mac and the iPhone apart', () => {
    expect(detectOs(nav('Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/142', 'Win32'))).toBe('windows')
    expect(detectOs(nav('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Chrome/142', 'MacIntel'))).toBe('mac')
    expect(detectOs(nav('Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) Safari', 'iPhone'))).toBe('ios')
    // An iPad reports itself as a Mac; the touch points give it away.
    expect(detectOs(nav('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Safari', 'MacIntel', 5))).toBe('ios')
    expect(detectOs(nav('Mozilla/5.0 (X11; Linux x86_64) Chrome/142', 'Linux x86_64'))).toBe('linux')
  })

  it('names the file manager and the cloud drive of each one', () => {
    expect(wordsFor('windows')).toMatchObject({ computer: 'PC', files: 'File Explorer', cloud: 'OneDrive', mod: 'Ctrl' })
    expect(wordsFor('mac')).toMatchObject({ computer: 'Mac', files: 'Finder', cloud: 'iCloud Drive', mod: '⌘' })
    expect(wordsFor('windows').showHidden).toMatch(/Hidden items/)
    expect(wordsFor('mac').keepDownloaded).toMatch(/Keep Downloaded/)
    expect(wordsFor('windows').keepDownloaded).toMatch(/Always keep on this device/)
    expect(wordsFor('linux').computer).toBe('computer')
  })

  it('uses ⌘ on a Mac and Ctrl on Windows for the same shortcut', () => {
    expect(shortcut('B', 'mac')).toBe('⌘B')
    expect(shortcut('B', 'windows')).toBe('Ctrl+B')
    expect(isMod({ metaKey: true, ctrlKey: false }, 'mac')).toBe(true)
    expect(isMod({ metaKey: true, ctrlKey: false }, 'windows')).toBe(false)
    expect(isMod({ metaKey: false, ctrlKey: true }, 'windows')).toBe(true)
    // Ctrl on a Mac is not the command key: it is for the context menu.
    expect(isMod({ metaKey: false, ctrlKey: true }, 'mac')).toBe(false)
  })

  it('names this device something recognisable', () => {
    expect(defaultName('ios')).toMatch(/iPhone|iPad/)
    expect(defaultName('windows')).toMatch(/^Windows PC · /)
    expect(defaultName('mac')).toMatch(/^Mac · /)
  })
})

describe('what each device asks for', () => {
  beforeEach(() => localStorage.clear())

  it('gives the phone everything and the computer the quiet set', () => {
    expect(defaultPrefs('ios')).toMatchObject({ timers: true, cultures: true, overnight: true })
    expect(defaultPrefs('windows')).toMatchObject({ timers: true, todos: true, cultures: false, overnight: false })
  })

  it('remembers a change on this device, and survives nonsense in storage', () => {
    savePrefs({ ...defaultPrefs('ios'), timers: false, morningAt: '06:45' })
    expect(loadPrefs()).toMatchObject({ timers: false, morningAt: '06:45' })
    localStorage.setItem('axolotl:notify-prefs', '{oh no')
    expect(loadPrefs()).toEqual(defaultPrefs())
  })

  it('says why push is unavailable rather than offering a button that cannot work', () => {
    expect(pushSupport('ios')).toEqual({ ok: false, reason: 'ios-not-installed' })
  })
})

describe('scheduling timers on the server', () => {
  const now = Date.parse('2026-12-01T10:00:00Z')
  const timer = { id: 't1', endsAt: '2026-12-01T10:30:00Z', title: 'Incubation is done', body: 'PCR', url: '/runs/r1' }

  it('schedules a new timer once', () => {
    const first = planJobs([timer], {}, now)
    expect(first.save).toEqual([{ id: 't1', fire_at: timer.endsAt, title: timer.title, body: 'PCR', url: '/runs/r1', cancelled: false }])
    expect(planJobs([timer], first.next, now).save).toEqual([])
  })

  it('re-schedules a timer whose end time moved', () => {
    const moved = { ...timer, endsAt: '2026-12-01T10:45:00Z' }
    expect(planJobs([moved], { t1: timer.endsAt }, now).save).toEqual([expect.objectContaining({ id: 't1', fire_at: moved.endsAt, cancelled: false })])
  })

  it('cancels a timer that was stopped before it rang', () => {
    expect(planJobs([], { t1: timer.endsAt }, now).save).toEqual([expect.objectContaining({ id: 't1', cancelled: true })])
  })

  it('leaves a timer that has already rung alone', () => {
    expect(planJobs([], { t1: '2026-12-01T09:00:00Z' }, now).save).toEqual([])
    // And does not schedule one whose end is already past: the alarm has sounded in the app.
    expect(planJobs([{ ...timer, endsAt: '2026-12-01T09:59:00Z' }], {}, now).save).toEqual([])
  })
})
