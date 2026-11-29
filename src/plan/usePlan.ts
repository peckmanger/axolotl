import { toEvent } from '../domain/calendar'
import { toTask } from '../domain/tasks'
import { useRecords } from '../storage/StorageProvider'

// Kept apart from the page so the experiment page can read the calendar
// without importing the calendar page, and the imports stay a tree.

export function useEvents() {
  return useRecords('calendar_events').map((r) => toEvent(r.data))
}

export function useTasks() {
  return useRecords('tasks').map((r) => toTask(r.data))
}
