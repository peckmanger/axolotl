// Instruments as records (V2.20.0).
//
// Until now an "incubator" or a "microscope" in a step was a name on this
// device (instruments.ts), which is fine for picking one in a dropdown and no
// use at all when the question is "which machine was that, and when was it
// last serviced?". So an instrument is now a record of its own: name, maker,
// model, serial, where it stands, and when it was last serviced and is next
// due. A step can point at one, and the run records which machine it was.
//
// The device list stays: a name typed into a step still gets remembered, and
// an instrument record is simply offered above those names. Nothing a person
// has already typed stops working.

export type InstrumentType =
  | 'incubator'
  | 'microscope'
  | 'centrifuge'
  | 'thermocycler'
  | 'gel_system'
  | 'imager'
  | 'spectrophotometer'
  | 'balance'
  | 'hood'
  | 'shaker'
  | 'water_bath'
  | 'freezer'
  | 'other'

export const INSTRUMENT_TYPES: { id: InstrumentType; label: string; short: string }[] = [
  { id: 'incubator', label: 'Incubator', short: 'Incub' },
  { id: 'microscope', label: 'Microscope', short: 'Scope' },
  { id: 'centrifuge', label: 'Centrifuge', short: 'Spin' },
  { id: 'thermocycler', label: 'Thermocycler', short: 'PCR' },
  { id: 'gel_system', label: 'Gel tank and power pack', short: 'Gel' },
  { id: 'imager', label: 'Gel or blot imager', short: 'Imager' },
  { id: 'spectrophotometer', label: 'Spectrophotometer / plate reader', short: 'Spec' },
  { id: 'balance', label: 'Balance', short: 'Balance' },
  { id: 'hood', label: 'Hood or cabinet', short: 'Hood' },
  { id: 'shaker', label: 'Shaker or rocker', short: 'Shaker' },
  { id: 'water_bath', label: 'Water bath or heat block', short: 'Bath' },
  { id: 'freezer', label: 'Freezer or fridge', short: 'Cold' },
  { id: 'other', label: 'Other', short: 'Other' },
]

export const instrumentTypeLabel = (t: InstrumentType) => INSTRUMENT_TYPES.find((x) => x.id === t)?.label ?? 'Instrument'

export interface Instrument {
  id: string
  name: string
  type: InstrumentType
  manufacturer: string | null
  model: string | null
  serial: string | null
  /** Room, bench or corridor. */
  location: string | null
  /** When it was last serviced, and when the next one is due (YYYY-MM-DD). */
  serviced_on: string | null
  service_due: string | null
  /** Out of action, so a step can say so before you walk over to it. */
  out_of_action: boolean
  notes: string | null
  deleted_at?: string | null
}

const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : null)
const day = (v: unknown) => str(v)?.slice(0, 10) ?? null

export function toInstrument(d: Record<string, unknown>): Instrument {
  return {
    id: String(d.id),
    name: String(d.name ?? ''),
    type: INSTRUMENT_TYPES.some((t) => t.id === d.type) ? (d.type as InstrumentType) : 'other',
    manufacturer: str(d.manufacturer),
    model: str(d.model),
    serial: str(d.serial),
    location: str(d.location),
    serviced_on: day(d.serviced_on),
    service_due: day(d.service_due),
    out_of_action: d.out_of_action === true,
    notes: str(d.notes),
    deleted_at: str(d.deleted_at),
  }
}

export const instrumentRow = (i: Instrument) => ({ ...i, deleted_at: i.deleted_at ?? null })

export const newInstrument = (type: InstrumentType = 'other'): Instrument => ({
  id: crypto.randomUUID(),
  name: '',
  type,
  manufacturer: null,
  model: null,
  serial: null,
  location: null,
  serviced_on: null,
  service_due: null,
  out_of_action: false,
  notes: null,
})

/** "Zeiss Axio Observer · 3250012" — the line under an instrument's name. */
export function instrumentDetail(i: Instrument): string {
  return [i.manufacturer, i.model, i.serial && `no. ${i.serial}`].filter(Boolean).join(' · ')
}

export type ServiceState = 'overdue' | 'soon' | 'ok' | 'unknown'

/** Where a service date stands, for the chip beside the name. `soon` is inside a month. */
export function serviceState(i: Pick<Instrument, 'service_due'>, today = new Date()): ServiceState {
  if (!i.service_due) return 'unknown'
  const due = new Date(`${i.service_due}T00:00:00Z`)
  if (Number.isNaN(due.getTime())) return 'unknown'
  const days = Math.round((due.getTime() - Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate())) / 86400000)
  if (days < 0) return 'overdue'
  if (days <= 31) return 'soon'
  return 'ok'
}

export const SERVICE_WORDS: Record<ServiceState, string> = {
  overdue: 'Service overdue',
  soon: 'Service due soon',
  ok: 'Serviced',
  unknown: 'No service date',
}

/**
 * Which instrument types an Incubation or an Imaging step should offer. The
 * old device-kept name lists are keyed `incubator` and `microscope`, so the
 * records offered beside them are of matching types.
 */
export const TYPES_FOR_STEP: Record<'incubator' | 'microscope', InstrumentType[]> = {
  incubator: ['incubator', 'water_bath', 'shaker'],
  microscope: ['microscope', 'imager'],
}

/** Instruments of these types, in action first, then by name. */
export function instrumentsOfType(list: Instrument[], types: InstrumentType[]): Instrument[] {
  return list
    .filter((i) => !i.deleted_at && types.includes(i.type))
    .sort((a, b) => Number(a.out_of_action) - Number(b.out_of_action) || a.name.localeCompare(b.name))
}

/** Sorting the list page offers. */
export type InstrumentSort = 'name' | 'type' | 'service' | 'location'

export function sortInstruments(list: Instrument[], by: InstrumentSort): Instrument[] {
  const order: ServiceState[] = ['overdue', 'soon', 'unknown', 'ok']
  return [...list].sort((a, b) => {
    switch (by) {
      case 'type':
        return a.type.localeCompare(b.type) || a.name.localeCompare(b.name)
      case 'location':
        return (a.location ?? '~').localeCompare(b.location ?? '~') || a.name.localeCompare(b.name)
      case 'service':
        return order.indexOf(serviceState(a)) - order.indexOf(serviceState(b)) || (a.service_due ?? '~').localeCompare(b.service_due ?? '~')
      default:
        return a.name.localeCompare(b.name)
    }
  })
}
