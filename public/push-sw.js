/* Axolotl push handlers, loaded into the generated service worker with
   importScripts (vite.config.ts → workbox.importScripts).

   push               show the notification the server sent, and bump the
                      badge on the app icon (iPhone home screen, Windows and
                      Mac dock) so something waiting is visible at a glance.
   notificationclick  open Axolotl at the right page, reusing an open window.

   iOS ends a web app's push subscription if a push arrives and nothing is
   shown, so every push shows a notification, even a malformed one. */

self.addEventListener('push', (event) => {
  let data = {}
  try {
    data = event.data ? event.data.json() : {}
  } catch (e) {
    data = { title: 'Axolotl', body: event.data ? event.data.text() : '' }
  }
  const scope = self.registration.scope
  const title = typeof data.title === 'string' && data.title ? data.title : 'Axolotl'
  const options = {
    body: typeof data.body === 'string' ? data.body : '',
    tag: typeof data.tag === 'string' ? data.tag : undefined,
    renotify: data.kind === 'timer',
    requireInteraction: data.kind === 'timer',
    icon: scope + 'icons/icon-192.png',
    badge: scope + 'icons/icon-192.png',
    data: { url: typeof data.url === 'string' && data.url.startsWith('/') ? data.url : '/' },
  }
  event.waitUntil(
    (async () => {
      await self.registration.showNotification(title, options)
      if (!('setAppBadge' in self.navigator)) return
      // The badge is how many notifications are waiting, counted after this
      // one is up. At least one, because this one just arrived.
      const shown = await self.registration.getNotifications()
      await self.navigator.setAppBadge(Math.max(shown.length, 1)).catch(() => undefined)
    })(),
  )
})

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const scope = self.registration.scope
  // In-app paths start with "/"; the app lives under the scope (e.g. /axolotl/).
  const path = (event.notification.data && event.notification.data.url) || '/'
  const target = new URL(path.replace(/^\//, ''), scope).href
  event.waitUntil(
    (async () => {
      const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
      for (const w of wins) {
        if (w.url.startsWith(scope)) {
          await w.focus()
          w.postMessage({ type: 'axolotl:navigate', url: path })
          return
        }
      }
      await self.clients.openWindow(target)
    })(),
  )
})
