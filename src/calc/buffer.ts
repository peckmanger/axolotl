import { num, sig, vol } from './format'
import { base, fail, rowsOf, VOL, type CalcDef, type Field } from './types'

// A medium or buffer made from stock solutions: each component's volume is
// final ÷ stock × total volume, with the diluent making up the rest.

const fields: Field[] = [
  { key: 'volume', label: 'Final volume', kind: 'number', default: '500', units: VOL, defaultUnit: 'ml' },
  { key: 'diluent', label: 'Diluent', kind: 'select', default: 'water', options: [
    { id: 'water', label: 'Water' },
    { id: 'medium', label: 'Base medium' },
    { id: 'pbs', label: 'PBS' },
  ] },
  {
    key: 'components',
    label: 'Components',
    kind: 'list',
    addLabel: 'Add component',
    max: 20,
    default: [
      { name: 'Albumax', stock: '10', final: '0.5', unit: '%' },
      { name: 'Hypoxanthine', stock: '50', final: '0.2', unit: 'mM' },
      { name: 'Gentamicin', stock: '50', final: '0.02', unit: 'mg/ml' },
    ],
    item: [
      { key: 'name', label: 'Component', kind: 'text', default: '' },
      { key: 'stock', label: 'Stock', kind: 'number', default: '10' },
      { key: 'final', label: 'Final', kind: 'number', default: '1' },
      { key: 'unit', label: 'Unit', kind: 'text', default: '' },
    ],
  },
]

export const mediumBuffer: CalcDef = {
  id: 'medium',
  label: 'Medium / buffer',
  blurb: 'Mix a medium or buffer from stock solutions; each stock and its final strength use the same unit.',
  fields,
  notes: ['Volume of each stock = final ÷ stock × total volume. The stock and final values of a component must be in the same unit.'],
  compute(v) {
    const V = base(fields, v, 'volume')
    const comps = rowsOf(v, 'components').filter((c) => c.name?.trim() || num(c.stock) > 0)
    if (!(V > 0)) return fail('Enter the final volume.')
    if (!comps.length) return fail('Add at least one component.')

    const rows: string[][] = []
    let used = 0
    for (const [i, c] of comps.entries()) {
      const stock = num(c.stock)
      const final = num(c.final)
      if (!(stock > 0 && final > 0)) return fail(`Enter the stock and final strength of component ${i + 1}.`)
      if (final > stock) return fail(`${c.name?.trim() || `Component ${i + 1}`} can't end up stronger than its stock.`)
      const litres = (final / stock) * V
      used += litres
      rows.push([c.name?.trim() || `Component ${i + 1}`, `${sig(stock)} ${c.unit ?? ''}`.trim(), `${sig(final)} ${c.unit ?? ''}`.trim(), `1:${sig(stock / final)}`, vol(litres)])
    }
    if (used > V) return fail(`The stocks come to ${vol(used)}, more than the ${vol(V)} you want. Use stronger stocks or a bigger volume.`)

    const diluent = { water: 'Water', medium: 'Base medium', pbs: 'PBS' }[String(v.diluent)] ?? 'Water'
    return {
      summary: `${comps.length} stocks in ${vol(V)}, made up with ${vol(V - used)} ${diluent.toLowerCase()}`,
      rows: [
        { label: diluent, value: vol(V - used), strong: true },
        { label: 'Stocks in total', value: vol(used) },
      ],
      table: { columns: ['Component', 'Stock', 'Final', 'Dilution', 'Volume'], rows, total: ['Total', '', '', '', vol(V)] },
      warnings: rows.some((r) => num(r[4]) === 0) ? [] : [],
    }
  },
}
