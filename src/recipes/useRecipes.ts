import { useMemo } from 'react'
import { toRecipe, type Recipe } from '../domain/recipes'
import type { Storage } from '../storage/storage'
import { useOptionalRecords } from '../storage/StorageProvider'

/** What is asked before a recipe goes for good. */
export const DELETE_RECIPE = (name: string) =>
  `Delete “${name || 'Unnamed recipe'}” for good? This cannot be undone. Archive it instead if you might want it back.`

/** Off this device, the folder and the server. Nothing changes when the server cannot be reached. */
export async function deleteRecipe(storage: Storage, id: string): Promise<void> {
  try {
    await storage.purge('recipes', [id])
  } catch (e) {
    throw new Error(`The recipe could not be deleted, so it is still here (${e instanceof Error ? e.message : String(e)}). Try again when you are online, or archive it.`)
  }
}

/**
 * The recipe book, retired recipes left out. Kept apart from the pages so
 * Prep-ahead, the protocol builder and a run can read it without importing a
 * page, and so it is empty rather than an error where there is no storage.
 */
export function useRecipes(): Recipe[] {
  const records = useOptionalRecords('recipes', { lab: true })
  return useMemo(() => records.map((r) => toRecipe(r.data)).filter((r) => !r.deleted_at), [records])
}
