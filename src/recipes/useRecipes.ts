import { useMemo } from 'react'
import { toRecipe, type Recipe } from '../domain/recipes'
import { useOptionalRecords } from '../storage/StorageProvider'

/**
 * The recipe book, retired recipes left out. Kept apart from the pages so
 * Prep-ahead, the protocol builder and a run can read it without importing a
 * page, and so it is empty rather than an error where there is no storage.
 */
export function useRecipes(): Recipe[] {
  const records = useOptionalRecords('recipes')
  return useMemo(() => records.map((r) => toRecipe(r.data)).filter((r) => !r.deleted_at), [records])
}
