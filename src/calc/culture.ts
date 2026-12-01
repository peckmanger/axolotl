import { num, sig } from './format'
import { fail, type CalcDef, type Field } from './types'
import { splitPlan } from '../domain/cultures'

// The split calculator. The maths is in src/domain/cultures.ts, because the
// culture page works out the same numbers when you log a split; this wraps
// it as a calculator so it can also be used on its own and inside a protocol.

const fields: Field[] = [
  { key: 'parasitaemia', label: 'Count now', kind: 'number', default: '4', unit: '%', hint: 'What the smear or the flow reader says.' },
  { key: 'target', label: 'Count wanted after the split', kind: 'number', default: '0.5', unit: '%' },
  { key: 'volume', label: 'Volume after the split', kind: 'number', default: '10', unit: 'mL' },
  { key: 'haematocrit', label: 'Haematocrit after the split', kind: 'number', default: '4', unit: '%' },
]

const ml = (x: number) => (x < 1 ? `${sig(x * 1000)} µL` : `${sig(x)} mL`)

export const cultureSplit: CalcDef = {
  id: 'culture_split',
  label: 'Culture split',
  blurb: 'How much to carry over, how much blood and medium to add.',
  fields,
  notes: ['Carried-over culture counts towards the haematocrit, so the volumes add up to the volume you asked for.', 'Dilution = count now ÷ count wanted.'],
  compute(v) {
    const plan = splitPlan({
      parasitaemia: num(v.parasitaemia),
      target: num(v.target),
      volume: num(v.volume),
      haematocrit: num(v.haematocrit),
    })
    if ('error' in plan) return fail(plan.error)
    return {
      summary: `Carry ${ml(plan.carryMl)} into ${ml(plan.bloodMl)} cells + ${ml(plan.mediumMl)} medium · 1:${sig(plan.factor)}`,
      rows: [
        { label: 'Carry over', value: ml(plan.carryMl), strong: true },
        { label: 'Add cells', value: ml(plan.bloodMl), strong: true },
        { label: 'Add medium', value: ml(plan.mediumMl), strong: true },
        { label: 'Dilution', value: `1:${sig(plan.factor)}` },
      ],
      warnings: plan.warnings,
    }
  },
}
