import { mass, molar, num, sig, vol } from './format'
import { base, CONC, fail, MASS, MOLAR, str, unitOf, VOL, type CalcDef, type CalcOutput, type Field, type Quantity } from './types'

export const out = (key: string, label: string, quantity: Quantity, value: number, unit: string, family?: string): CalcOutput => ({ key, label, quantity, value, unit, ...(family ? { family } : {}) })

// The everyday calculators: molarity, dilution, weight/volume %, agarose gels
// and RCF ↔ RPM.

const molarityFields: Field[] = [
  {
    key: 'solve',
    label: 'Work out',
    kind: 'select',
    default: 'mass',
    options: [
      { id: 'mass', label: 'Mass to weigh' },
      { id: 'conc', label: 'Concentration' },
      { id: 'volume', label: 'Volume' },
    ],
  },
  {
    key: 'compound',
    label: 'Compound',
    kind: 'text',
    default: '',
    placeholder: 'Type a name, e.g. NaCl, Tris, HEPES',
    lookup: 'mw',
    fills: 'mw',
    hint: 'Searches your reagents and the chemical library, and fills in the molecular weight.',
  },
  { key: 'mw', label: 'Molecular weight', kind: 'number', default: '', unit: 'g/mol', placeholder: 'from the bottle' },
  { key: 'conc', label: 'Concentration', kind: 'number', default: '1', units: MOLAR, defaultUnit: 'M', showIf: (v) => v.solve !== 'conc' },
  { key: 'volume', label: 'Volume', kind: 'number', default: '100', units: VOL, defaultUnit: 'ml', showIf: (v) => v.solve !== 'volume' },
  { key: 'mass', label: 'Mass', kind: 'number', default: '1', units: MASS, defaultUnit: 'g', showIf: (v) => v.solve !== 'mass' },
]

export const molarity: CalcDef = {
  id: 'molarity',
  label: 'Molarity',
  blurb: 'Mass, concentration and volume from a molecular weight.',
  fields: molarityFields,
  notes: ['mass = concentration × volume × molecular weight'],
  compute(v) {
    const mw = num(v.mw)
    const what = str(v, 'compound').trim()
    const of = what ? ` ${what}` : ''
    const c = base(molarityFields, v, 'conc')
    const V = base(molarityFields, v, 'volume')
    const m = base(molarityFields, v, 'mass')
    if (!(mw > 0)) return fail('Pick a compound or enter the molecular weight.')
    if (v.solve === 'mass') {
      if (!(c > 0 && V > 0)) return fail('Enter concentration and volume.')
      const g = c * V * mw
      return {
        summary: `Weigh ${mass(g)}${of}, make up to ${vol(V)}`,
        rows: [{ label: 'Weigh', value: mass(g), strong: true }],
        warnings: [],
        outputs: [out('conc', 'Concentration made', 'conc', c, unitOf(molarityFields, v, 'conc').id, 'molar'), out('volume', 'Volume made', 'volume', V, unitOf(molarityFields, v, 'volume').id)],
      }
    }
    if (v.solve === 'conc') {
      if (!(m > 0 && V > 0)) return fail('Enter mass and volume.')
      const M = m / mw / V
      return {
        summary: `${mass(m)}${of} in ${vol(V)} is ${molar(M)}`,
        rows: [{ label: 'Concentration', value: molar(M), strong: true }],
        warnings: [],
        outputs: [out('conc', 'Concentration', 'conc', M, 'mM', 'molar'), out('volume', 'Volume made', 'volume', V, unitOf(molarityFields, v, 'volume').id)],
      }
    }
    if (!(m > 0 && c > 0)) return fail('Enter mass and concentration.')
    const L = m / mw / c
    return {
      summary: `Dissolve ${mass(m)}${of} in ${vol(L)} for ${molar(c)}`,
      rows: [{ label: 'Make up to', value: vol(L), strong: true }],
      warnings: [],
      outputs: [out('conc', 'Concentration made', 'conc', c, unitOf(molarityFields, v, 'conc').id, 'molar'), out('volume', 'Volume made', 'volume', L, 'ml')],
    }
  },
}

// ------------------------------------------------------------------ dilution

const dilutionFields: Field[] = [
  {
    key: 'mode',
    label: 'Type',
    kind: 'select',
    default: 'single',
    options: [
      { id: 'single', label: 'Single dilution (C1V1 = C2V2)' },
      { id: 'serial', label: 'Serial dilution' },
    ],
  },
  { key: 'c1', label: 'Stock concentration (C1)', kind: 'number', default: '10', units: CONC, defaultUnit: 'mM' },
  { key: 'c2', label: 'Final concentration (C2)', kind: 'number', default: '1', units: CONC, defaultUnit: 'mM', showIf: (v) => v.mode !== 'serial' },
  { key: 'v2', label: 'Final volume (V2)', kind: 'number', default: '1', units: VOL, defaultUnit: 'ml', showIf: (v) => v.mode !== 'serial' },
  { key: 'factor', label: 'Dilution factor per tube', kind: 'number', default: '10', unit: '×', showIf: (v) => v.mode === 'serial' },
  { key: 'steps', label: 'Number of tubes', kind: 'number', default: '6', showIf: (v) => v.mode === 'serial' },
  { key: 'transfer', label: 'Volume carried over', kind: 'number', default: '100', units: VOL, defaultUnit: 'ul', showIf: (v) => v.mode === 'serial' },
]

export const dilution: CalcDef = {
  id: 'dilution',
  label: 'Dilution',
  blurb: 'C1V1 = C2V2, or a whole serial dilution series.',
  fields: dilutionFields,
  compute(v) {
    const u1 = unitOf(dilutionFields, v, 'c1')
    const c1 = base(dilutionFields, v, 'c1')
    if (!(c1 > 0)) return fail('Enter the stock concentration.')

    if (v.mode === 'serial') {
      const f = num(v.factor)
      const n = Math.floor(num(v.steps))
      const t = base(dilutionFields, v, 'transfer')
      if (!(f > 1)) return fail('The dilution factor must be more than 1.')
      if (!(n >= 1 && n <= 24)) return fail('Use between 1 and 24 tubes.')
      if (!(t > 0)) return fail('Enter the volume carried over.')
      const diluent = t * (f - 1)
      const rows = Array.from({ length: n }, (_, i) => [String(i + 1), `1:${sig(f ** (i + 1))}`, `${sig(c1 / u1.factor / f ** (i + 1))} ${u1.label}`])
      return {
        summary: `${n} tubes, ${vol(diluent)} diluent each, carry ${vol(t)} along`,
        rows: [
          { label: 'Diluent per tube', value: vol(diluent), strong: true },
          { label: 'Carry over', value: vol(t), strong: true },
        ],
        table: { columns: ['Tube', 'Dilution', 'Concentration'], rows },
        warnings: [`Discard ${vol(t)} from the last tube so every tube holds ${vol(diluent)}.`],
      }
    }

    const u2 = unitOf(dilutionFields, v, 'c2')
    if (u1.family !== u2.family) return fail('Use the same kind of unit for both concentrations, for example both molar.')
    const c2 = base(dilutionFields, v, 'c2')
    const v2 = base(dilutionFields, v, 'v2')
    if (!(c2 > 0 && v2 > 0)) return fail('Enter the final concentration and volume.')
    if (c2 > c1) return fail('The final concentration is higher than the stock.')
    const v1 = (c2 * v2) / c1
    return {
      summary: `${vol(v1)} stock + ${vol(v2 - v1)} diluent`,
      rows: [
        { label: 'Stock (V1)', value: vol(v1), strong: true },
        { label: 'Diluent', value: vol(v2 - v1), strong: true },
        { label: 'Dilution', value: `1:${sig(c1 / c2)}` },
      ],
      warnings: v1 < 0.5e-6 ? ['Under 0.5 µL of stock is hard to pipette accurately. Consider an intermediate dilution.'] : [],
      outputs: [out('c2', 'Final concentration', 'conc', c2, u2.id, u2.family), out('v2', 'Final volume', 'volume', v2, unitOf(dilutionFields, v, 'v2').id), out('v1', 'Stock (V1)', 'volume', v1, 'ul')],
    }
  },
}

// ------------------------------------------------------------------ percent

const percentFields: Field[] = [
  {
    key: 'basis',
    label: 'Kind of percentage',
    kind: 'select',
    default: 'wv',
    options: [
      { id: 'wv', label: 'Weight / volume — g per 100 mL' },
      { id: 'ww', label: 'Weight / weight — g per 100 g' },
      { id: 'vv', label: 'Volume / volume — mL per 100 mL' },
    ],
  },
  {
    key: 'solve',
    label: 'Work out',
    kind: 'select',
    default: 'amount',
    options: [
      { id: 'amount', label: 'How much to add' },
      { id: 'percent', label: 'The percentage' },
      { id: 'total', label: 'How much solution it makes' },
    ],
  },
  { key: 'percent', label: 'Percentage', kind: 'number', default: '5', unit: '%', showIf: (v) => v.solve !== 'percent' },
  { key: 'mass', label: 'Amount to add', kind: 'number', default: '0.3', units: MASS, defaultUnit: 'ug', showIf: (v) => v.solve !== 'amount' && v.basis !== 'vv' },
  { key: 'addVol', label: 'Amount to add', kind: 'number', default: '5', units: VOL, defaultUnit: 'ml', showIf: (v) => v.solve !== 'amount' && v.basis === 'vv' },
  { key: 'volume', label: 'Final volume of solution', kind: 'number', default: '30', units: VOL, defaultUnit: 'ml', showIf: (v) => v.solve !== 'total' && v.basis !== 'ww' },
  { key: 'totalMass', label: 'Final weight of mixture', kind: 'number', default: '100', units: MASS, defaultUnit: 'g', showIf: (v) => v.solve !== 'total' && v.basis === 'ww' },
]

const BASIS = {
  wv: { name: '(w/v)', per: '100 mL', addMass: true, totalMass: false },
  ww: { name: '(w/w)', per: '100 g', addMass: true, totalMass: true },
  vv: { name: '(v/v)', per: '100 mL', addMass: false, totalMass: false },
} as const

export const percent: CalcDef = {
  id: 'percent',
  label: 'Percentage solutions',
  blurb: 'w/v, w/w and v/v, solved for the amount, the percentage or the volume it makes.',
  fields: percentFields,
  notes: [
    'w/v is grams of solute in 100 mL of finished solution; w/w is grams in 100 g of mixture; v/v is millilitres in 100 mL of finished solution.',
    'All three are "per 100 of the finished thing", not per 100 of the solvent, so make up to the final volume rather than adding to it.',
    'Kept to significant figures, so 0.3 µg in 30 mL reads as 0.001 %, never 0.00 %.',
  ],
  compute(v) {
    const b = BASIS[(str(v, 'basis') || 'wv') as keyof typeof BASIS] ?? BASIS.wv
    // Everything in base units: grams and litres. For w/w the "total" is a mass.
    const amount = b.addMass ? base(percentFields, v, 'mass') : base(percentFields, v, 'addVol')
    const total = b.totalMass ? base(percentFields, v, 'totalMass') : base(percentFields, v, 'volume')
    // Work in the units the percentage is written in: grams, or millilitres.
    const soluteQ = b.addMass ? amount : amount * 1000
    const totalQ = b.totalMass ? total : total * 1000
    const amountUnit = (x: number) => (b.addMass ? mass(x) : vol(x))
    const totalUnit = (x: number) => (b.totalMass ? mass(x) : vol(x))

    if (v.solve === 'percent') {
      if (!(amount > 0)) return fail('Enter the amount you are adding.')
      if (!(total > 0)) return fail(b.totalMass ? 'Enter the final weight.' : 'Enter the final volume.')
      const p = (soluteQ / totalQ) * 100
      return {
        summary: `${amountUnit(amount)} in ${totalUnit(total)} is ${sig(p)} % ${b.name}`,
        rows: [{ label: 'Concentration', value: `${sig(p)} % ${b.name}`, strong: true }],
        warnings: p > 100 ? ['Over 100 % — check the inputs.'] : [],
      }
    }

    const p = num(v.percent)
    if (!(p > 0)) return fail('Enter the percentage.')

    if (v.solve === 'total') {
      if (!(amount > 0)) return fail('Enter the amount you are adding.')
      const tq = (soluteQ / p) * 100
      const t = b.totalMass ? tq : tq / 1000
      return {
        summary: `${amountUnit(amount)} makes ${totalUnit(t)} of ${sig(p)} % ${b.name}`,
        rows: [{ label: b.totalMass ? 'Final weight' : 'Make up to', value: totalUnit(t), strong: true }],
        warnings: [],
      }
    }

    if (!(total > 0)) return fail(b.totalMass ? 'Enter the final weight.' : 'Enter the final volume.')
    const aq = (p / 100) * totalQ
    const a = b.addMass ? aq : aq / 1000
    const warnings: string[] = []
    if (p > 100) warnings.push('Over 100 % — check the inputs.')
    if (!b.totalMass) warnings.push(`Make up to ${vol(total)} rather than adding ${vol(total)} of solvent.`)
    return {
      summary: b.totalMass
        ? `Weigh ${mass(a)} into ${mass(total - a)} of solvent, ${mass(total)} in all`
        : b.addMass
          ? `Weigh ${mass(a)}, make up to ${totalUnit(total)}`
          : `Measure out ${vol(a)}, make up to ${totalUnit(total)}`,
      rows: [{ label: b.addMass ? 'Weigh' : 'Measure out', value: amountUnit(a), strong: true }],
      warnings,
    }
  },
}

// ------------------------------------------------------------------ agarose

const agaroseFields: Field[] = [
  { key: 'percent', label: 'Gel percentage', kind: 'number', default: '1', unit: '%' },
  { key: 'volume', label: 'Gel volume', kind: 'number', default: '50', unit: 'mL' },
  { key: 'buffer', label: 'Running buffer', kind: 'select', default: 'TAE', options: ['TAE', 'TBE'].map((b) => ({ id: b, label: `1× ${b}` })), hint: 'Only changes the recipe label: the agarose mass is the same either way' },
  { key: 'stain', label: 'Stain stock', kind: 'number', default: '10000', unit: '× concentrate', hint: 'e.g. SYBR Safe 10000×. Leave empty for no stain' },
]

export const agaroseGel: CalcDef = {
  id: 'agarose',
  label: 'Agarose gel',
  blurb: 'Agarose, buffer and stain for any gel percentage and volume.',
  fields: agaroseFields,
  notes: [
    'TAE and TBE need the same mass of agarose, so the choice only changes the label on the flask.',
    'TBE resolves small fragments better and is the usual pick above about 2 %; TAE is kinder to large fragments and to anything you will cut out and use downstream, since borate inhibits some enzymes.',
  ],
  compute(v) {
    const p = num(v.percent)
    const ml = num(v.volume)
    if (!(p > 0 && ml > 0)) return fail('Enter the gel percentage and volume.')
    const g = (p / 100) * ml
    const stain = num(v.stain)
    const rows = [
      { label: 'Agarose', value: mass(g), strong: true },
      { label: `1× ${str(v, 'buffer')}`, value: vol(ml / 1000), strong: true },
    ]
    if (stain > 0) rows.push({ label: 'Stain', value: vol(ml / 1000 / stain), strong: true })
    return {
      summary: `${mass(g)} agarose in ${vol(ml / 1000)} 1× ${str(v, 'buffer')}${stain > 0 ? ` + ${vol(ml / 1000 / stain)} stain` : ''}`,
      rows,
      warnings: p > 3 ? ['Over 3 % agarose is hard to dissolve and pour.'] : p < 0.5 ? ['Under 0.5 % the gel is very fragile.'] : [],
    }
  },
}

// ------------------------------------------------------------------ RCF ↔ RPM

const rcfFields: Field[] = [
  {
    key: 'mode',
    label: 'Convert',
    kind: 'select',
    default: 'rcf',
    options: [
      { id: 'rcf', label: 'rpm → × g' },
      { id: 'rpm', label: '× g → rpm' },
    ],
  },
  { key: 'radius', label: 'Rotor radius', kind: 'number', default: '8.4', unit: 'cm', hint: 'Rotor centre to the bottom of the tube; printed on the rotor or in its manual' },
  { key: 'rpm', label: 'Speed', kind: 'number', default: '13000', unit: 'rpm', showIf: (v) => v.mode !== 'rpm' },
  { key: 'rcf', label: 'Force', kind: 'number', default: '500', unit: '× g', showIf: (v) => v.mode === 'rpm' },
]

export const rcfRpm: CalcDef = {
  id: 'rcf',
  label: 'RCF ↔ RPM',
  blurb: 'Speed and g-force for your rotor.',
  fields: rcfFields,
  notes: ['RCF = 1.118 × 10⁻⁵ × radius (cm) × rpm²'],
  compute(v) {
    const r = num(v.radius)
    if (!(r > 0)) return fail('Enter the rotor radius.')
    if (v.mode === 'rpm') {
      const g = num(v.rcf)
      if (!(g > 0)) return fail('Enter the force.')
      const rpm = Math.sqrt(g / (1.118e-5 * r))
      return {
        summary: `${sig(g)} × g is ${sig(Math.round(rpm))} rpm at ${r} cm`,
        rows: [{ label: 'Speed', value: `${sig(Math.round(rpm))} rpm`, strong: true }],
        warnings: [],
      }
    }
    const rpm = num(v.rpm)
    if (!(rpm > 0)) return fail('Enter the speed.')
    const g = 1.118e-5 * r * rpm * rpm
    return {
      summary: `${sig(Math.round(rpm))} rpm is ${sig(Math.round(g))} × g at ${r} cm`,
      rows: [{ label: 'Force', value: `${sig(Math.round(g))} × g`, strong: true }],
      warnings: [],
    }
  },
}
