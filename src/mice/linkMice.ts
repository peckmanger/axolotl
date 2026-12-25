import { dayOf } from '../domain/calendar'
import { mouseEventRow, mouseRow, newMouseEvent, showMouse, toMouse, type Mouse } from '../domain/mice'
import type { MiceModule, Module } from '../domain/modules'
import type { ProtocolVersion } from '../domain/protocols'
import type { Row } from '../storage/kinds'
import type { Storage } from '../storage/storage'

// Linking the mice of a protocol's Mice element to the experiment it is being
// run for (V2.M2.0).
//
// Run from two places: automatically when a run starts, and by hand from the
// experiment page. Both end in the same state, and both are safe to repeat —
// a mouse already linked to the experiment with the same details is left
// alone, so starting a second run of the same protocol writes no second line
// into its history.

export const miceModulesOf = (modules: Module[]) => modules.filter((m): m is MiceModule => m.type === 'mice')

const groupName = (m: MiceModule, mouseId: string) => m.groups.find((g) => g.mouseIds.includes(mouseId))?.name ?? null

/**
 * What a mouse should look like once the element has been applied, and the
 * line its history gains. Null when it already says all of this.
 */
export function applyMiceModule(
  mouse: Mouse,
  m: MiceModule,
  experimentId: string | null,
  experimentName: string,
  now = new Date(),
): { mouse: Mouse; text: string } | null {
  const next: Mouse = {
    ...mouse,
    experiment_ref: experimentId ?? mouse.experiment_ref,
    status: mouse.status === 'left' ? mouse.status : 'study',
    study_group: groupName(m, mouse.id) ?? mouse.study_group,
    infecting_parasite: m.parasite ?? mouse.infecting_parasite,
    cell_line: m.cellLine ?? mouse.cell_line,
    transfected: m.transfection || mouse.transfected,
    bleed_every_days: m.bleedEveryDays ?? mouse.bleed_every_days,
    // Day 0 is set once: a second run of the same protocol does not move the
    // day a mouse was infected.
    infected_on: m.infection ? (mouse.infected_on ?? dayOf(now)) : mouse.infected_on,
  }
  const changed = (Object.keys(next) as (keyof Mouse)[]).filter((k) => next[k] !== mouse[k])
  if (!changed.length) return null
  const said = [
    experimentId && mouse.experiment_ref !== experimentId ? `linked to ${experimentName || 'an experiment'}` : '',
    next.study_group !== mouse.study_group && next.study_group ? `group ${next.study_group}` : '',
    next.infected_on !== mouse.infected_on && next.infected_on ? `infected on ${next.infected_on}` : '',
    next.infecting_parasite !== mouse.infecting_parasite && next.infecting_parasite ? `with ${next.infecting_parasite}` : '',
    next.cell_line !== mouse.cell_line && next.cell_line ? `cell line ${next.cell_line}` : '',
    next.transfected !== mouse.transfected ? 'from a transfection' : '',
  ]
    .filter(Boolean)
    .join(', ')
  return { mouse: next, text: `${showMouse(mouse.number)} ${said || 'put on the study'}` }
}

/**
 * Applies every Mice element of a protocol version. Returns how many mice
 * were touched, so the caller can say so.
 */
export async function linkMiceOf(
  storage: Storage,
  version: ProtocolVersion,
  experiment: { id: string; name: string } | null,
  now = new Date(),
): Promise<number> {
  const elements = miceModulesOf(version.modules)
  if (!elements.length) return 0
  const wanted = new Set(elements.flatMap((e) => e.mouseIds))
  if (!wanted.size) return 0
  const all = (await storage.list('mice')).map((r) => toMouse(r.data))
  let touched = 0
  for (const element of elements) {
    for (const id of element.mouseIds) {
      const mouse = all.find((x) => x.id === id)
      if (!mouse || mouse.deleted_at) continue
      const applied = applyMiceModule(mouse, element, experiment?.id ?? null, experiment?.name ?? '', now)
      if (!applied) continue
      await storage.save('mice', mouseRow(applied.mouse) as unknown as Row)
      await storage.save(
        'mouse_events',
        mouseEventRow(newMouseEvent(mouse.id, 'experiment', applied.text, { experiment_ref: experiment?.id ?? null })) as unknown as Row,
      )
      touched++
    }
  }
  return touched
}
