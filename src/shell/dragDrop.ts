import { useEffect } from 'react'

// V2.11.0: dragging, everywhere it is the obvious gesture.
//
// Every link in the app is already draggable — the browser makes anchors
// draggable for free — so rather than mark up every list, one listener on the
// document turns any dragged link into something the app understands: where
// it points and what it is called. The tab strip and the sidebar then accept
// a drop, and the pointer carries a small pill that says what is in hand.

/** Our own payload, so a drop from outside the app is ignored. */
export const DRAG_MIME = 'application/x-axolotl'

export interface DragItem {
  /** A path inside the app, with its query: `/projects/abc`. */
  path: string
  title: string
}

const base = () => import.meta.env.BASE_URL.replace(/\/$/, '')

/** The in-app path an anchor points at, or null when it leaves the app. */
export function pathOfHref(href: string): string | null {
  let url: URL
  try {
    url = new URL(href, window.location.href)
  } catch {
    return null
  }
  if (url.origin !== window.location.origin) return null
  const b = base()
  if (b && !url.pathname.startsWith(b)) return null
  const path = (b ? url.pathname.slice(b.length) : url.pathname) || '/'
  if (!path.startsWith('/')) return null
  return path + url.search
}

/** The pill that follows the pointer: the app's own, not a ghost of the row. */
function dragImage(title: string): HTMLElement {
  const el = document.createElement('div')
  el.className = 'dragpill'
  el.textContent = title
  document.body.append(el)
  // Firefox needs the node in the document when the image is set, and gone
  // again right after; a frame is enough for the browser to take its picture.
  setTimeout(() => el.remove(), 0)
  return el
}

export function writeDrag(dt: DataTransfer, item: DragItem) {
  dt.setData(DRAG_MIME, JSON.stringify(item))
  dt.setData('text/plain', item.title)
  dt.effectAllowed = 'copyLink'
}

/** What is being dragged, if it is ours. */
export function readDrag(dt: DataTransfer | null): DragItem | null {
  if (!dt) return null
  try {
    const raw = dt.getData(DRAG_MIME)
    if (!raw) return null
    const item = JSON.parse(raw) as DragItem
    return typeof item?.path === 'string' ? { path: item.path, title: String(item.title ?? item.path) } : null
  } catch {
    return null
  }
}

/** True while one of ours is in the air: `dragover` cannot read the data. */
export const hasDrag = (dt: DataTransfer | null) => !!dt && dt.types.includes(DRAG_MIME)

/**
 * Turns every dragged link in the app into a `DragItem`. Mounted once by the
 * shell.
 */
export function useLinkDragging() {
  useEffect(() => {
    const onStart = (e: DragEvent) => {
      if (!e.dataTransfer || e.dataTransfer.types.includes(DRAG_MIME)) return
      const a = (e.target as HTMLElement | null)?.closest?.('a[href]') as HTMLAnchorElement | null
      if (!a || a.dataset.noDrag === 'true') return
      const path = pathOfHref(a.getAttribute('href') ?? '')
      if (!path) return
      const title = (a.dataset.dragTitle ?? a.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 80) || path
      writeDrag(e.dataTransfer, { path, title })
      e.dataTransfer.setDragImage(dragImage(title), 12, 12)
    }
    document.addEventListener('dragstart', onStart)
    return () => document.removeEventListener('dragstart', onStart)
  }, [])
}
