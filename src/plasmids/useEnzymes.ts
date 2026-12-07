import { useEffect, useState } from 'react'
import { allEnzymes, ENZYMES_EVENT } from '../domain/enzymeStore'
import type { Enzyme } from '../domain/enzymes'

/** The enzyme repository as it stands: the built-in set plus your own. */
export function useEnzymes(): Enzyme[] {
  const [list, setList] = useState<Enzyme[]>(() => allEnzymes())
  useEffect(() => {
    const read = () => setList(allEnzymes())
    read()
    window.addEventListener(ENZYMES_EVENT, read)
    window.addEventListener('storage', read)
    return () => {
      window.removeEventListener(ENZYMES_EVENT, read)
      window.removeEventListener('storage', read)
    }
  }, [])
  return list
}

const CHOSEN = 'axolotl:enzymes-chosen'
const DEFAULT_CHOSEN = ['EcoRI', 'BamHI', 'HindIII', 'XhoI', 'NotI']

/** Which enzymes the map and the tables show. Remembered on this device. */
export function useChosenEnzymes(): [string[], (names: string[]) => void] {
  const [chosen, setChosen] = useState<string[]>(() => {
    try {
      const raw = JSON.parse(localStorage.getItem(CHOSEN) ?? 'null') as unknown
      if (Array.isArray(raw)) return raw.filter((n): n is string => typeof n === 'string')
    } catch {
      // no storage: the starting set
    }
    return DEFAULT_CHOSEN
  })
  const set = (names: string[]) => {
    setChosen(names)
    try {
      localStorage.setItem(CHOSEN, JSON.stringify(names))
    } catch {
      // storage unavailable
    }
  }
  return [chosen, set]
}
