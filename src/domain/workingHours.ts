// When you are in the lab. Set in Settings → Working hours; anything that
// plans work for you (experiments, to-dos, culture care) reads it.

export interface WorkingHours {
  /** 'HH:MM' */
  start: string
  /** 'HH:MM' */
  end: string
  /** JS getDay() numbers: 0 = Sunday, 1–5 = Monday to Friday. */
  days: number[]
}

export const DEFAULT_WORKING_HOURS: WorkingHours = { start: '09:00', end: '18:00', days: [1, 2, 3, 4, 5] }
