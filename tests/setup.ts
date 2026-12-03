import 'fake-indexeddb/auto'
import '@testing-library/jest-dom/vitest'
import { configure } from '@testing-library/react'

// Testing Library waits one second by default. These tests drive the real
// app — IndexedDB, the folder mirror, the sync engine — and the database
// tests run a real Postgres in a worker beside them, so a correct test can
// miss that second on a loaded machine and fail for no reason. A longer wait
// costs nothing when the app behaves, and the suite stopped failing at random.
configure({ asyncUtilTimeout: 15000 })

// ProseMirror (the rich-text editor) measures the page; jsdom has no layout,
// so give it the empty measurements a hidden element would have.
if (typeof window !== 'undefined') {
  const rect = () => ({ x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, toJSON: () => ({}) })
  const rects = () => Object.assign([], { item: () => null }) as unknown as DOMRectList
  if (!Range.prototype.getClientRects) Range.prototype.getClientRects = rects
  if (!Range.prototype.getBoundingClientRect) Range.prototype.getBoundingClientRect = rect as () => DOMRect
  if (!(Element.prototype as Partial<Element>).getClientRects) Element.prototype.getClientRects = rects
  if (!document.elementFromPoint) document.elementFromPoint = () => null
}
