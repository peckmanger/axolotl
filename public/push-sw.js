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

/* V2.13.2 — telling pages when a new worker has taken over.

   Until V2.12.1 this worker answered every navigation inside its scope with
   the app's own shell, the public demo at /axolotl/demo/ included, so the
   demo showed the sign-in screen. The new worker leaves /demo/ alone and
   (workbox skipWaiting + clientsClaim, vite.config.ts) takes over as soon as
   it has downloaded instead of waiting for every Axolotl page to be closed.
   A page that is already open was still served by the old worker, so it is
   told to reload itself; Axolotl does that only at a demo address, where
   there is nothing to lose. WindowClient.navigate() would do it from here,
   but it crashes Chromium, so the page does its own reloading. */
self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
      for (const w of wins) w.postMessage({ type: 'axolotl:worker-changed' })
    })(),
  )
})
