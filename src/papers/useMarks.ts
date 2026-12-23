import { useCallback, useEffect, useRef, useState } from 'react'
import { isEmptyMark, marksRow, toMarks, type PaperMark } from '../domain/paperMarks'
import { errorText } from '../lib/useAction'
import type { Row } from '../storage/kinds'
import { useStorage } from '../storage/StorageProvider'

// The annotations of the paper being read: what is on screen, saved to the
// folder a moment after each change, and undo.

const PAUSE = 500

export interface Marks {
  marks: PaperMark[]
  /** Changes them. `quiet` leaves undo alone, for a change that belongs to the one before it. */
  change: (fn: (marks: PaperMark[]) => PaperMark[], quiet?: boolean) => void
  undo: () => void
  redo: () => void
  /** Saves what is still waiting. */
  flush: () => Promise<void>
  ready: boolean
  error: string | null
}

export function useMarks(paperId: string): Marks {
  const { storage } = useStorage()
  const [marks, setMarks] = useState<PaperMark[]>([])
  const [ready, setReady] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const now = useRef<PaperMark[]>([])
  const past = useRef<PaperMark[][]>([])
  const future = useRef<PaperMark[][]>([])
  const waiting = useRef<ReturnType<typeof setTimeout> | null>(null)
  const saving = useRef<Promise<void>>(Promise.resolve())
  const busy = useRef(0)

  const show = useCallback((next: PaperMark[]) => {
    now.current = next
    setMarks(next)
  }, [])

  useEffect(() => {
    let live = true
    const load = () =>
      void storage.cache.get('paper_marks', paperId).then((r) => {
        // What is typed here and not saved yet is newer than what was read.
        if (!live || waiting.current || busy.current) return
        const saved = r && !r.data.deleted_at ? toMarks(r.data) : []
        if (JSON.stringify(saved) !== JSON.stringify(now.current.filter((m) => !isEmptyMark(m)))) show(saved)
        setReady(true)
      })
    load()
    const off = storage.cache.subscribe((kinds) => kinds.has('paper_marks') && !storage.readOnly && load())
    return () => {
      live = false
      off()
    }
  }, [storage, paperId, show])

  const flush = useCallback(() => {
    if (!waiting.current) return saving.current
    clearTimeout(waiting.current)
    const list = now.current.filter((m) => !isEmptyMark(m))
    busy.current++
    saving.current = saving.current.then(async () => {
      try {
        await storage.save('paper_marks', marksRow(paperId, list) as Row)
        setError(null)
      } catch (e) {
        setError(errorText(e))
      } finally {
        busy.current--
      }
    })
    waiting.current = null
    return saving.current
  }, [storage, paperId])

  // Leaving the tab in the middle of a word saves the word.
  useEffect(() => {
    const leave = () => void flush()
    window.addEventListener('pagehide', leave)
    return () => {
      window.removeEventListener('pagehide', leave)
      leave()
    }
  }, [flush])

  const put = useCallback(
    (next: PaperMark[]) => {
      show(next)
      if (waiting.current) clearTimeout(waiting.current)
      waiting.current = setTimeout(() => void flush(), PAUSE)
    },
    [show, flush],
  )
  const change = useCallback(
    (fn: (marks: PaperMark[]) => PaperMark[], quiet = false) => {
      const next = fn(now.current)
      if (next === now.current) return
      if (!quiet) {
        past.current = [...past.current.slice(-99), now.current]
        future.current = []
      }
      // The demo says that nothing is kept when you mark something, not when a box finds its height.
      if (quiet && storage.readOnly) show(next)
      else put(next)
    },
    [put, show, storage],
  )
  const undo = useCallback(() => {
    const last = past.current.pop()
    if (!last) return
    future.current.push(now.current)
    put(last)
  }, [put])
  const redo = useCallback(() => {
    const next = future.current.pop()
    if (!next) return
    past.current.push(now.current)
    put(next)
  }, [put])

  return { marks, change, undo, redo, flush, ready, error }
}
