// Timer alarms: a beep, a vibration and (if allowed) a system notification.
//
// Browsers only play sound after a tap, so the audio is unlocked when you
// start a timer. On the iPhone the alarm sounds while Axolotl is open; when
// it is in the background iOS pauses web apps, so the alarm sounds as soon as
// you come back to it.

let ctx: AudioContext | null = null

export function primeAudio() {
  try {
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
    if (!AC) return
    ctx ??= new AC()
    if (ctx.state === 'suspended') void ctx.resume()
  } catch {
    // no audio on this device
  }
}

export function ring() {
  try {
    navigator.vibrate?.([300, 150, 300, 150, 300])
  } catch {
    // ignore
  }
  if (!ctx) return
  const t0 = ctx.currentTime
  for (let i = 0; i < 3; i++) {
    const o = ctx.createOscillator()
    const g = ctx.createGain()
    o.type = 'square'
    o.frequency.value = 880
    g.gain.setValueAtTime(0.0001, t0 + i * 0.45)
    g.gain.exponentialRampToValueAtTime(0.25, t0 + i * 0.45 + 0.02)
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + i * 0.45 + 0.3)
    o.connect(g).connect(ctx.destination)
    o.start(t0 + i * 0.45)
    o.stop(t0 + i * 0.45 + 0.32)
  }
}

export async function askNotifications() {
  try {
    if ('Notification' in window && Notification.permission === 'default') await Notification.requestPermission()
  } catch {
    // not supported
  }
}

export async function notify(title: string, body: string, tag: string) {
  try {
    if (!('Notification' in window) || Notification.permission !== 'granted') return
    const reg = await navigator.serviceWorker?.getRegistration()
    if (reg) await reg.showNotification(title, { body, tag, icon: `${import.meta.env.BASE_URL}icons/icon-192.png` })
    else new Notification(title, { body, tag })
  } catch {
    // ignore
  }
}

const KEY = 'axolotl:alerted-timers'

/** Each finished timer alerts once, even across reloads. */
export function alertOnce(id: string): boolean {
  try {
    const seen = new Set<string>(JSON.parse(localStorage.getItem(KEY) ?? '[]'))
    if (seen.has(id)) return false
    seen.add(id)
    localStorage.setItem(KEY, JSON.stringify([...seen].slice(-200)))
    return true
  } catch {
    return true
  }
}
