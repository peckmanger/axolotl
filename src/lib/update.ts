// Tells the app when a new version has been downloaded, so it can offer a
// Reload button. Nothing reloads on its own: that could interrupt a run.

type Apply = () => Promise<void>
let apply: Apply | null = null
const listeners = new Set<(ready: boolean) => void>()

export function updateReady(fn: Apply) {
  apply = fn
  listeners.forEach((l) => l(true))
}

export function onUpdate(l: (ready: boolean) => void) {
  listeners.add(l)
  l(apply !== null)
  return () => {
    listeners.delete(l)
  }
}

export function applyUpdate() {
  if (apply) void apply()
  else location.reload()
}
