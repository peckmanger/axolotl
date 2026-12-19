import { out } from './basic'
import { mass, molar, num, sig, vol } from './format'
import { base, fail, MOLAR, str, unitOf, VOL, type CalcDef, type Field } from './types'

// Stock and working solution (V2.2.0): the commonest thing in the lab done in
// one go. Weigh a compound into a concentrated stock, then dilute that stock
// into each condition — with the solvent that ends up in the cells worked out,
// because that is the number the vehicle control has to match.

const SOLVENTS = [
  { id: 'dmso', label: 'DMSO' },
  { id: 'ethanol', label: 'Ethanol' },
  { id: 'methanol', label: 'Methanol' },
  { id: 'water', label: 'Water' },
  { id: 'pbs', label: 'PBS' },
  { id: 'other', label: 'Other' },
]
/** Solvents whose share in the final mix does not matter. */
const HARMLESS = new Set(['water', 'pbs'])

const fields: Field[] = [
  { key: 'compound', label: 'Compound', kind: 'text', default: '', placeholder: 'Type a name, e.g. chloroquine', lookup: 'mw', fills: 'mw' },
  { key: 'mw', label: 'Molecular weight', kind: 'number', default: '', unit: 'g/mol', placeholder: 'from the bottle' },
  { key: 'solvent', label: 'Solvent for the stock', kind: 'select', default: 'dmso', options: SOLVENTS },
  { key: 'stock', label: 'Stock concentration', kind: 'number', default: '100', units: MOLAR, defaultUnit: 'mM' },
  { key: 'stockVol', label: 'Stock volume to make', kind: 'number', default: '1', units: VOL, defaultUnit: 'ml' },
  { key: 'working', label: 'Working concentration', kind: 'number', default: '10', units: MOLAR, defaultUnit: 'uM' },
  { key: 'workVol', label: 'Volume of each condition', kind: 'number', default: '10', units: VOL, defaultUnit: 'ml' },
  { key: 'conditions', label: 'Number of conditions', kind: 'number', count: true, default: '1', hint: 'Every tube, flask or well that gets the working solution' },
  { key: 'maxSolvent', label: 'Most solvent you accept', kind: 'number', default: '0.5', unit: '%', hint: 'In the final mix. 0.1–0.5 % DMSO is the usual limit for cells.', showIf: (v) => !HARMLESS.has(String(v.solvent)) },
  { key: 'minPipette', label: 'Smallest volume you pipette', kind: 'number', default: '1', unit: 'µL' },
]

/** The next round number at or above x: 1, 2, 5, 10, 20, 50 … */
export function niceUp(x: number): number {
  if (!(x > 0)) return x
  const p = 10 ** Math.floor(Math.log10(x))
  for (const m of [1, 2, 5, 10]) if (m * p >= x * (1 - 1e-9)) return m * p
  return 10 * p
}

/** The next round number at or below x: 1, 2, 5, 10, 20, 50 … */
export function niceDown(x: number): number {
  if (!(x > 0)) return x
  const p = 10 ** Math.floor(Math.log10(x))
  for (const m of [10, 5, 2, 1]) if (m * p <= x * (1 + 1e-9)) return m * p
  return p
}

export const stockSolution: CalcDef = {
  id: 'stock',
  label: 'Stock and working solution',
  blurb: 'Weigh a compound into a stock, dilute it into each condition, and see the solvent left in the cells.',
  fields,
  notes: ['mass = stock concentration × stock volume × molecular weight', 'stock per condition = working concentration × condition volume ÷ stock concentration', 'solvent % = stock per condition ÷ condition volume × 100'],
  compute(v) {
    const mw = num(v.mw)
    const cs = base(fields, v, 'stock')
    const vs = base(fields, v, 'stockVol')
    const cw = base(fields, v, 'working')
    const vw = base(fields, v, 'workVol')
    const n = Math.floor(num(v.conditions))
    const solvent = SOLVENTS.find((s) => s.id === v.solvent) ?? SOLVENTS[0]
    const harmless = HARMLESS.has(solvent.id)
    const maxPct = num(v.maxSolvent)
    const minUl = num(v.minPipette)
    const what = str(v, 'compound').trim()
    if (!(cs > 0)) return fail('Enter the stock concentration.')
    if (!(cw > 0 && vw > 0)) return fail('Enter the working concentration and the volume of each condition.')
    if (!(n >= 1)) return fail('Make at least one condition.')
    if (cw >= cs) return fail('The working concentration must be below the stock concentration.')

    const v1 = (cw * vw) / cs
    const diluent = vw - v1
    const pct = (v1 / vw) * 100
    const needed = v1 * n
    const grams = mw > 0 && vs > 0 ? cs * vs * mw : NaN
    const su = unitOf(fields, v, 'stock')
    const warnings: string[] = []

    if (!harmless && maxPct > 0 && pct > maxPct) {
      const better = niceUp((cw * 100) / maxPct)
      warnings.push(`${sig(pct)} % ${solvent.label} in each condition is above your limit of ${sig(maxPct)} %. A stock of ${molar(better)} or more keeps it at or under ${sig(maxPct)} %.`)
    }
    if (minUl > 0 && v1 < minUl * 1e-6) {
      const lower = niceDown((cw * vw) / (minUl * 1e-6)) // a stock no stronger than this keeps V1 pipettable
      warnings.push(`${vol(v1)} of stock per condition is below ${sig(minUl)} µL and hard to pipette accurately. Make an intermediate dilution, or use a stock of about ${molar(lower)} or weaker${harmless ? '' : ', as long as the solvent stays within your limit'}.`)
    }
    if (vs > 0 && needed > vs) warnings.push(`The conditions need ${vol(needed)} of stock but you are making ${vol(vs)}. Make at least ${vol(needed)}.`)
    if (!(mw > 0)) warnings.push('Pick the compound or enter its molecular weight to get the mass to weigh.')

    const rows = [
      ...(grams > 0 ? [{ label: 'Weigh', value: mass(grams), strong: true }] : []),
      ...(vs > 0 ? [{ label: `${solvent.label} for the stock`, value: vol(vs), strong: true }] : []),
      { label: 'Stock per condition', value: vol(v1), strong: true },
      { label: 'Diluent per condition', value: vol(diluent), strong: true },
      ...(!harmless ? [{ label: `${solvent.label} in each condition`, value: `${sig(pct)} %`, strong: true }] : []),
      { label: 'Stock used in all', value: vol(needed) },
      { label: 'Dilution', value: `1:${sig(cs / cw)}` },
    ]
    return {
      summary: `${grams > 0 ? `Weigh ${mass(grams)}${what ? ` ${what}` : ''} into ${vol(vs)} ${solvent.label}; ` : ''}${vol(v1)} stock + ${vol(diluent)} per condition${harmless ? '' : ` (${sig(pct)} % ${solvent.label})`}`,
      rows,
      table:
        n > 1
          ? { columns: ['', 'Per condition', `All ${n}`], rows: [['Stock', vol(v1), vol(needed)], ['Diluent', vol(diluent), vol(diluent * n)], ['Total', vol(vw), vol(vw * n)]] }
          : undefined,
      warnings,
      outputs: [
        out('stock', 'Stock concentration', 'conc', cs, su.id, 'molar'),
        out('working', 'Working concentration', 'conc', cw, unitOf(fields, v, 'working').id, 'molar'),
        out('v1', 'Stock per condition', 'volume', v1, 'ul'),
        out('workVol', 'Volume of each condition', 'volume', vw, unitOf(fields, v, 'workVol').id),
      ],
    }
  },
}
