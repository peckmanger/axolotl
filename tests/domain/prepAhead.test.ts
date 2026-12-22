import { leadDay, prepAhead, prepSummary, prepTaskTitle, usableOn, type PrepInput } from '../../src/domain/prepAhead'
import { newComponent, newRecipe } from '../../src/domain/recipes'
import { newLot, newReagent } from '../../src/domain/reagents'
import { newTask } from '../../src/domain/tasks'
import type { Module } from '../../src/domain/modules'

// Prep-ahead (V2.27.0): what has to be made, ordered or booked before the
// days that are planned, and by when.

const WEEK = ['2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02', '2027-01-03']
const WORK_DAYS = [1, 2, 3, 4, 5]

const reagentStep = (name: string, recipeId?: string): Module => ({ id: `m-${name}`, type: 'reagent', name, amount: '10', unit: 'mL', ...(recipeId ? { recipeId } : {}) })
const equipmentStep = (name: string, leadDays: number): Module => ({ id: `e-${name}`, type: 'equipment', name, leadDays })

const base = (modules: Module[], over: Partial<PrepInput> = {}): PrepInput => ({
  today: '2026-12-21',
  days: WEEK,
  experiments: [{ id: 'x1', name: 'Invasion assay', day: '2026-12-30', versions: [{ name: 'Invasion', modules }] }],
  recipes: [],
  reagents: [],
  lots: [],
  hours: { start: '09:00', end: '18:00', days: WORK_DAYS },
  ...over,
})

describe('counting back', () => {
  it('steps over the weekend when only working days count', () => {
    // Three working days before Monday 28 Dec is Wednesday 23 Dec.
    expect(leadDay('2026-12-28', 3, WORK_DAYS)).toBe('2026-12-23')
    // Without working days, every day counts.
    expect(leadDay('2026-12-28', 3)).toBe('2026-12-25')
    expect(leadDay('2026-12-28', 0, WORK_DAYS)).toBe('2026-12-28')
  })
})

describe('what has to be made', () => {
  const recipe = newRecipe('Complete medium', { shelf_life_days: 14, components: [newComponent({ name: 'Albumax', stock: 10, final: 0.5, unit: '%' })] })

  it('puts a recipe-backed reagent step on the make list, due the working day before', () => {
    const items = prepAhead(base([reagentStep('Complete medium', recipe.id)], { recipes: [recipe] }))
    expect(items).toHaveLength(1)
    expect(items[0].kind).toBe('make')
    expect(items[0].what).toBe('Complete medium · 500 mL')
    expect(items[0].forDay).toBe('2026-12-30')
    expect(items[0].byDay).toBe('2026-12-29')
    expect(items[0].why).toBe('Invasion assay · 2026-12-30')
    expect(items[0].to).toBe(`/recipes/${recipe.id}`)
    expect(prepSummary(items)).toBe('1 to make')
  })

  it('finds the recipe by name when the step does not name one', () => {
    const items = prepAhead(base([reagentStep('Complete medium')], { recipes: [recipe] }))
    expect(items.map((i) => i.kind)).toEqual(['make'])
  })

  it('never has you make something earlier than it keeps', () => {
    const fresh = newRecipe('Fresh buffer', { shelf_life_days: 0 })
    const items = prepAhead(base([reagentStep(fresh.name)], { recipes: [fresh], rules: { makeLeadDays: 5 } }))
    // It keeps no days, so it is made on the day itself.
    expect(items[0].byDay).toBe('2026-12-30')
  })
})

describe('what has to be ordered', () => {
  const reagent = newReagent('Q5 polymerase', { catalogue_no: 'M0491' })

  it('asks for an order when nothing on the shelf is good on the day', () => {
    const items = prepAhead(base([reagentStep('Q5 polymerase')], { reagents: [reagent], lots: [] }))
    expect(items[0].kind).toBe('order')
    expect(items[0].what).toBe('Q5 polymerase · M0491')
    // Five working days before Wednesday 30 Dec is Wednesday 23 Dec.
    expect(items[0].byDay).toBe('2026-12-23')
  })

  it('says nothing when a lot is in stock and still good', () => {
    const lot = newLot(reagent, '2026-12-01', { expires_on: '2027-06-01' })
    expect(usableOn(reagent, [lot], '2026-12-30')).toBe(true)
    expect(prepAhead(base([reagentStep('Q5 polymerase')], { reagents: [reagent], lots: [lot] }))).toEqual([])
  })

  it('asks again when the only lot expires before the day', () => {
    const lot = newLot(reagent, '2026-12-01', { expires_on: '2026-12-24' })
    expect(usableOn(reagent, [lot], '2026-12-30')).toBe(false)
    expect(prepAhead(base([reagentStep('Q5 polymerase')], { reagents: [reagent], lots: [lot] }))[0].kind).toBe('order')
  })
})

describe('what has to be booked', () => {
  it('takes the step\u2019s own lead time, and the setting when it has none', () => {
    const own = prepAhead(base([equipmentStep('Confocal', 7)]))
    expect(own[0].kind).toBe('book')
    expect(own[0].byDay).toBe('2026-12-21')
    const fallback = prepAhead(base([equipmentStep('Plate reader', 0)], { rules: { bookLeadDays: 2 } }))
    expect(fallback[0].byDay).toBe('2026-12-28')
  })
})

describe('the list as a whole', () => {
  const recipe = newRecipe('Wash buffer')
  const reagent = newReagent('Saponin')

  it('is one line per thing, soonest deadline first, and knows a to-do that covers it', () => {
    const input = base([reagentStep('Wash buffer', recipe.id), reagentStep('Saponin'), equipmentStep('Confocal', 7)], { recipes: [recipe], reagents: [reagent] })
    const items = prepAhead(input)
    expect(items.map((i) => i.kind)).toEqual(['book', 'order', 'make'])
    expect(items.map((i) => i.byDay)).toEqual(['2026-12-21', '2026-12-23', '2026-12-29'])

    const covered = prepAhead({ ...input, tasks: [newTask(prepTaskTitle(items[0]), null, items[0].byDay)] })
    expect(covered[0].task).toBeTruthy()
    expect(covered[1].task).toBeUndefined()
  })

  it('ignores experiments outside the days asked for, and ones that are done', () => {
    const recipes = [recipe]
    const far = base([reagentStep('Wash buffer', recipe.id)], {
      recipes,
      experiments: [{ id: 'x2', name: 'Later', day: '2027-02-02', versions: [{ name: 'Invasion', modules: [reagentStep('Wash buffer', recipe.id)] }] }],
    })
    expect(prepAhead(far)).toEqual([])
  })

  it('marks a deadline that has already gone', () => {
    const items = prepAhead(base([equipmentStep('Confocal', 7)], { today: '2026-12-27' }))
    expect(items[0].late).toBe(true)
  })

  it('orders a reagent once for two experiments, by the earlier deadline, but makes a batch for each day', () => {
    const shared = newReagent('Saponin')
    const recipe2 = newRecipe('Shared buffer')
    const two = (modules: Module[]) => ({
      recipes: [recipe2],
      reagents: [shared],
      experiments: [
        { id: 'a', name: 'A', day: '2026-12-30', versions: [{ name: 'p', modules }] },
        { id: 'b', name: 'B', day: '2026-12-29', versions: [{ name: 'p', modules }] },
      ],
    })
    const ordered = prepAhead(base([], two([reagentStep('Saponin')])))
    expect(ordered).toHaveLength(1)
    expect(ordered[0].byDay).toBe('2026-12-22')

    const made = prepAhead(base([], two([reagentStep('Shared buffer', recipe2.id)])))
    expect(made.map((i) => i.byDay)).toEqual(['2026-12-28', '2026-12-29'])
  })
})
