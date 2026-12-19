import { mmss, num, pickUnit, sig, ul, vol } from './format'
import { polymerase, polymerases } from './polymerases'
import { fail, pmol, rowsOf, str, type CalcDef, type Field } from './types'

// SDS-PAGE gels, PCR master mixes and Gibson assembly, plus a generic
// master mix. The fixes noted in the plan are applied here: the stacking gel
// percentage is a real input, buffer strengths are labelled, and a Gibson
// reaction that can't hold the DNA is refused rather than "topped up".

// ------------------------------------------------------------------ SDS-PAGE

const sdsFields: Field[] = [
  { key: 'gels', label: 'Number of gels', kind: 'number', default: '2' },
  { key: 'resolving', label: 'Resolving gel', kind: 'number', default: '12', unit: '%' },
  { key: 'stacking', label: 'Stacking gel', kind: 'number', default: '4', unit: '%' },
  { key: 'resVol', label: 'Resolving volume per gel', kind: 'number', default: '5', unit: 'mL', hint: 'A 1.0 mm mini gel takes about 5 mL' },
  { key: 'stackVol', label: 'Stacking volume per gel', kind: 'number', default: '2', unit: 'mL' },
  { key: 'excess', label: 'Extra gel mix to make', kind: 'number', default: '10', unit: '%', hint: 'Covers what stays in the pipette and the tube' },
  { key: 'stock', label: 'Acrylamide stock', kind: 'select', default: '30', options: ['30', '40'].map((x) => ({ id: x, label: `${x} % acrylamide/bis` })) },
  { key: 'resBuf', label: 'Resolving buffer stock (Tris pH 8.8)', kind: 'number', default: '4', unit: '×' },
  { key: 'stackBuf', label: 'Stacking buffer stock (Tris pH 6.8)', kind: 'number', default: '8', unit: '×' },
  { key: 'aps', label: '10 % APS', kind: 'number', default: '10', unit: 'µL per mL of gel' },
  { key: 'temed', label: 'TEMED', kind: 'number', default: '1', unit: 'µL per mL of gel' },
]

function gelMix(totalMl: number, pct: number, stock: number, bufX: number, apsPerMl: number, temedPerMl: number) {
  const total = totalMl * 1000
  const acryl = (total * pct) / stock
  const buf = total / bufX
  const aps = apsPerMl * totalMl
  const temed = temedPerMl * totalMl
  return { acryl, buf, aps, temed, water: total - acryl - buf - aps - temed, total }
}

export const sdsPage: CalcDef = {
  id: 'sds_page',
  label: 'SDS-PAGE gel',
  blurb: 'Resolving and stacking gels at any percentage, with the buffer strengths spelled out.',
  fields: sdsFields,
  notes: [
    'The stacking gel percentage is yours to set; 4 % is the usual choice.',
    'Buffer volumes come from the stock strengths above: resolving uses volume ÷ 4 for a 4× stock, stacking volume ÷ 8 for an 8× stock.',
    'SDS is assumed to be in the Tris buffers. Add APS and TEMED last, just before pouring.',
  ],
  compute(v) {
    const n = num(v.gels)
    const ex = 1 + (num(v.excess) || 0) / 100
    const stock = num(v.stock)
    const res = num(v.resolving)
    const st = num(v.stacking)
    const resBuf = num(v.resBuf)
    const stackBuf = num(v.stackBuf)
    if (!(n > 0)) return fail('Enter the number of gels.')
    if (!(res > 0 && st > 0)) return fail('Enter both gel percentages.')
    if (res > stock || st > stock) return fail(`A gel can't be stronger than the ${stock} % acrylamide stock.`)
    if (!(resBuf > 0 && stackBuf > 0)) return fail('Enter both buffer stock strengths.')
    const r = gelMix(n * num(v.resVol) * ex, res, stock, resBuf, num(v.aps), num(v.temed))
    const k = gelMix(n * num(v.stackVol) * ex, st, stock, stackBuf, num(v.aps), num(v.temed))
    if (!(r.total > 0 && k.total > 0)) return fail('Enter the gel volumes.')
    if (r.water < 0 || k.water < 0) return fail('The components come to more than the gel volume. Use a stronger acrylamide or buffer stock.')
    return {
      summary: `${n} × ${res} % resolving and ${st} % stacking gel`,
      rows: [
        { label: `Resolving (${res} %)`, value: vol(r.total / 1e6), strong: true },
        { label: `Stacking (${st} %)`, value: vol(k.total / 1e6), strong: true },
      ],
      table: {
        columns: ['Component (µL)', `Resolving ${res} %`, `Stacking ${st} %`],
        rows: [
          ['Water', ul(r.water), ul(k.water)],
          [`${stock} % acrylamide/bis`, ul(r.acryl), ul(k.acryl)],
          [`Tris buffer (${resBuf}× / ${stackBuf}×)`, ul(r.buf), ul(k.buf)],
          ['10 % APS', ul(r.aps), ul(k.aps)],
          ['TEMED', ul(r.temed), ul(k.temed)],
        ],
        total: ['Total', ul(r.total), ul(k.total)],
      },
      warnings: [`Includes ${sig((ex - 1) * 100)} % extra.`],
    }
  },
}

// ------------------------------------------------------------------ PCR

// Follows Paul's PCR sheet: the master mix carries the water, buffer, dNTPs
// and template, and each tube then gets its own primers and enzyme, so one
// mix can serve several different PCRs. A gradient is simply one PCR spread
// over several tubes. Mix volumes and cycling conditions come from the
// polymerase record, which is editable.

const pcrFields = (): Field[] => [
  { key: 'polymerase', label: 'Polymerase', kind: 'select', default: 'taq', options: polymerases().map((p) => ({ id: p.id, label: p.name })), hint: 'Add your own, or change the conditions, with "Polymerases" above' },
  { key: 'pcrs', label: 'Number of PCRs', kind: 'number', count: true, default: '1', hint: 'Different reactions pipetted from the one master mix' },
  {
    key: 'type',
    label: 'Type of PCR',
    kind: 'select',
    default: 'single',
    options: [
      { id: 'single', label: 'Single — one tube each' },
      { id: 'gradient', label: 'Gradient — several tubes each' },
    ],
  },
  { key: 'gradTubes', label: 'Tubes per gradient', kind: 'number', default: '8', showIf: (v) => v.type === 'gradient' },
  { key: 'annealLow', label: 'Annealing temperature, lowest', kind: 'number', default: '55', unit: '°C', showIf: (v) => v.type === 'gradient' },
  { key: 'annealHigh', label: 'Annealing temperature, highest', kind: 'number', default: '68', unit: '°C', showIf: (v) => v.type === 'gradient' },
  { key: 'anneal', label: 'Annealing temperature', kind: 'number', default: '', unit: '°C', placeholder: 'from the polymerase', hint: 'Usually the lower primer Tm plus a degree or two', showIf: (v) => v.type !== 'gradient' },
  { key: 'volume', label: 'Volume of each PCR', kind: 'number', default: '25', unit: 'µL' },
  { key: 'amplicon', label: 'Amplicon length', kind: 'number', default: '3000', unit: 'bp', hint: 'Sets the elongation time' },
  {
    key: 'template',
    label: 'Type of template DNA',
    kind: 'select',
    default: 'plasmid',
    options: [
      { id: 'plasmid', label: 'Plasmid' },
      { id: 'genomic', label: 'Genomic DNA' },
      { id: 'colony', label: 'Colony or other, added by hand' },
    ],
  },
  { key: 'templateConc', label: 'Template DNA concentration', kind: 'number', default: '4', unit: 'ng/µL', showIf: (v) => v.template !== 'colony' },
  { key: 'templateNg', label: 'Template per reaction', kind: 'number', default: '', unit: 'ng', placeholder: 'NEB default', hint: 'Empty uses 5 ng of plasmid or 100 ng of genomic DNA per 50 µL, scaled to your reaction volume', showIf: (v) => v.template !== 'colony' },
  { key: 'primerStock', label: 'Primer working concentration', kind: 'number', default: '10', unit: 'µM', hint: 'The dilution you pipette from, e.g. 10 µM is a 1:10 dilution of a 100 µM stock' },
  { key: 'excess', label: 'Extra master mix to make', kind: 'number', default: '20', unit: '%', hint: 'So the last tube is not short. 20 % follows your sheet' },
]

export const pcrMix: CalcDef = {
  id: 'pcr',
  label: 'PCR master mix',
  blurb: 'Master mix, what goes into each tube, and the cycler programme.',
  get fields() {
    return pcrFields()
  },
  notes: [
    'The master mix holds the water, buffer, dNTPs and template, so every tube gets the same template; the primers and the enzyme go into each tube separately.',
    'Template defaults are 5 ng of plasmid or 100 ng of genomic DNA per 50 µL reaction, scaled to your volume, and can be overridden above.',
    'Mix and cycling conditions come from the polymerase record. The built-in ones follow NEB (January 2025); edit them to match your own lab.',
  ],
  compute(v) {
    const p = polymerase(str(v, 'polymerase'))
    const pcrs = num(v.pcrs)
    const V = num(v.volume)
    const gradient = v.type === 'gradient'
    const perPcr = gradient ? num(v.gradTubes) : 1
    const ex = 1 + (num(v.excess) || 0) / 100
    const stock = num(v.primerStock)
    const amplicon = num(v.amplicon)
    if (!(pcrs > 0)) return fail('Enter the number of PCRs.')
    if (gradient && !(perPcr > 1)) return fail('A gradient needs at least two tubes.')
    if (!(V > 0)) return fail('Enter the volume of each PCR.')
    if (!(stock > 0)) return fail('Enter the primer working concentration.')
    if (!(stock >= p.primerUM)) return fail(`The primer working concentration must be at least the ${sig(p.primerUM)} µM wanted in the reaction.`)

    const byHand = v.template === 'colony'
    const defaultNg = (v.template === 'genomic' ? 100 : 5) * (V / 50)
    const templateNg = byHand ? 0 : num(v.templateNg) > 0 ? num(v.templateNg) : defaultNg
    const conc = num(v.templateConc)
    if (!byHand && !(conc > 0)) return fail('Enter the template DNA concentration.')
    const templateUl = byHand ? 0 : templateNg / conc

    // What each tube gets on its own.
    const primer = (V * p.primerUM) / stock
    const enzyme = (V * p.ulPer50) / 50
    const own: [string, number][] = [
      ['Forward primer', primer],
      ['Reverse primer', primer],
      [p.name, enzyme],
    ]
    // What they share.
    const shared: [string, number][] = [
      [`${sig(p.bufferX)}× ${p.buffer}`, V / p.bufferX],
      [`dNTPs (${sig(p.dntpStockMM)} mM)`, (V * p.dntpUM) / (p.dntpStockMM * 1000)],
    ]
    if (p.extra) shared.push([`${sig(p.extra.perX)}× ${p.extra.name}`, V / p.extra.perX])
    if (!byHand) shared.push(['Template DNA', templateUl])
    const sharedSum = shared.reduce((a, [, x]) => a + x, 0)
    const ownSum = own.reduce((a, [, x]) => a + x, 0)
    const water = V - sharedSum - ownSum
    if (water < 0) return fail(`The components come to ${sig(sharedSum + ownSum)} µL, more than the ${sig(V)} µL reaction. A more concentrated template, weaker primers or a bigger reaction will fix it.`)
    const mix: [string, number][] = [['MilliQ H₂O', water], ...shared]
    const mixPerTube = water + sharedSum

    const tubes = pcrs * perPcr
    const k = tubes * ex
    // pickUnit works in litres; these are microlitres.
    const mixUnit = pickUnit(mix.map(([, x]) => x * k * 1e-6).concat(mixPerTube * k * 1e-6))

    const extendS = Math.max(p.minExtendS, (p.secPerKb * amplicon) / 1000)
    const annealShown = gradient
      ? `${sig(num(v.annealLow))}–${sig(num(v.annealHigh))} °C`
      : num(v.anneal) > 0
        ? `${sig(num(v.anneal))} °C`
        : `${sig(p.annealC)} °C`

    const warnings: string[] = []
    if (!byHand && templateUl < 0.5) warnings.push(`Template is ${sig(templateUl)} µL per tube, which is hard to pipette. Dilute it, or let the master mix carry it as it does here.`)
    if (primer < 0.5) warnings.push(`Each primer is ${sig(primer)} µL per tube. A weaker working dilution would pipette better.`)
    if (enzyme < 0.3) warnings.push(`${p.name} is ${sig(enzyme)} µL per tube. Consider making an enzyme pre-dilution, or add it to the master mix if every tube uses this enzyme.`)
    if (!(amplicon > 0)) warnings.push('Enter the amplicon length to get the elongation time.')
    if (gradient && num(v.annealHigh) <= num(v.annealLow)) warnings.push('The highest gradient temperature should be above the lowest.')

    return {
      summary: `${mixUnit.show(mixPerTube * k * 1e-6)} ${mixUnit.unit} of master mix for ${sig(tubes)} tube${tubes === 1 ? '' : 's'}${gradient ? ` (${sig(pcrs)} × ${sig(perPcr)}-tube gradient)` : ''}`,
      rows: [
        { label: 'Master mix in total', value: `${mixUnit.show(mixPerTube * k * 1e-6)} ${mixUnit.unit}`, strong: true },
        { label: 'Master mix per tube', value: `${ul(mixPerTube)} µL`, strong: true },
        { label: 'Tubes', value: `${sig(tubes)}`, strong: true },
      ],
      tables: [
        {
          title: `Master mix — ${sig(tubes)} tube${tubes === 1 ? '' : 's'} plus ${sig((ex - 1) * 100)} %`,
          columns: ['Component', `1 reaction (µL)`, `All tubes (${mixUnit.unit})`],
          rows: mix.map(([name, x]) => [name, ul(x), mixUnit.show(x * k * 1e-6)]),
          total: ['Sum master mix', ul(mixPerTube), mixUnit.show(mixPerTube * k * 1e-6)],
        },
        {
          title: 'Each tube',
          columns: ['Component', 'µL'],
          rows: [['Master mix', ul(mixPerTube)], ...own.map(([name, x]) => [name, ul(x)] as string[])],
          total: ['Sum per tube', ul(V)],
          note: byHand ? 'Template is added by hand — a colony, or whatever you are screening.' : undefined,
        },
        {
          title: 'Cycler programme',
          columns: ['Step', '', 'Temperature', 'Time'],
          rows: [
            ['Initial denaturation', '', `${sig(p.initialC)} °C`, mmss(p.initialS)],
            ['Denaturation', `${sig(p.cycles)}×`, `${sig(p.denatureC)} °C`, mmss(p.denatureS)],
            ['Primer annealing', '', annealShown, mmss(p.annealS)],
            ['Elongation', '', `${sig(p.extendC)} °C`, mmss(extendS)],
            ['Final extension', '', `${sig(p.extendC)} °C`, mmss(p.finalS)],
            ['Hold', '', '4 °C', '∞'],
          ],
          // The cycle count belongs to all three steps it repeats.
          spans: [{ row: 1, col: 1, rows: 3 }],
          note: `Elongation is ${sig(p.secPerKb)} s per kb for ${sig(amplicon)} bp${gradient ? ', with the annealing step run as a gradient' : ''}.`,
        },
      ],
      warnings,
    }
  },
}

// ------------------------------------------------------------------ Gibson

const gibsonFields: Field[] = [
  {
    key: 'kit',
    label: 'Assembly kit',
    kind: 'select',
    default: 'hifi',
    options: [
      { id: 'hifi', label: 'NEBuilder HiFi (2×)' },
      { id: 'gibson', label: 'Gibson Assembly (2×)' },
    ],
    hint: 'Same arithmetic either way — both are 2× mixes. The choice changes the recommended DNA range and the incubation.',
  },
  { key: 'reaction', label: 'Reaction volume', kind: 'number', default: '20', unit: 'µL', hint: 'Half of it is master mix, so the DNA must fit in the other half' },
  { key: 'vectorBp', label: 'Vector length', kind: 'number', default: '5000', unit: 'bp' },
  { key: 'vectorNg', label: 'Vector amount', kind: 'number', default: '50', unit: 'ng', hint: 'NEB suggests 50–100 ng' },
  { key: 'vectorConc', label: 'Vector concentration', kind: 'number', default: '50', unit: 'ng/µL', hint: 'Nanograms per microlitre, as a Nanodrop reads it' },
  { key: 'ratio', label: 'Insert : vector ratio', kind: 'number', default: '', unit: ': 1', placeholder: 'auto', hint: 'Empty follows NEB: 2:1 for up to 3 fragments, 1:1 for more, 5:1 for inserts under 200 bp' },
  {
    key: 'inserts',
    label: 'Inserts',
    kind: 'list',
    addLabel: 'Add insert',
    max: 8,
    default: [{ name: 'Insert 1', bp: '1500', conc: '30' }],
    item: [
      { key: 'name', label: 'Name', kind: 'text', default: '' },
      { key: 'bp', label: 'Length (bp)', kind: 'number', default: '1000' },
      { key: 'conc', label: 'ng/µL', kind: 'number', default: '20' },
    ],
  },
]

export const gibson: CalcDef = {
  id: 'gibson',
  label: 'Gibson assembly',
  blurb: 'Insert amounts for any number of fragments, refusing anything that will not fit the reaction.',
  fields: gibsonFields,
  notes: [
    'pmol = ng ÷ (bp × 0.65).',
    'NEBuilder HiFi: 0.03–0.2 pmol of DNA in total for 2–3 fragments, 0.2–0.5 pmol for 4–6. Gibson Assembly: 0.02–0.5 pmol.',
    'The master mix is half the reaction, so the DNA has to fit in the other half.',
  ],
  compute(v) {
    const R = num(v.reaction)
    const vbp = num(v.vectorBp)
    const vc = num(v.vectorConc)
    const vng = num(v.vectorNg)
    const inserts = rowsOf(v, 'inserts')
    if (!(R > 0)) return fail('Enter the reaction volume.')
    if (!(vbp > 0 && vc > 0 && vng > 0)) return fail('Enter the vector length, amount and concentration.')
    if (!inserts.length) return fail('Add at least one insert.')
    for (const [i, ins] of inserts.entries()) {
      if (!(num(ins.bp) > 0 && num(ins.conc) > 0)) return fail(`Enter the length and concentration of insert ${i + 1}.`)
    }

    const fragments = inserts.length + 1
    const vpmol = pmol(vng, vbp)
    const rows: string[][] = [['Vector', `${sig(vbp)} bp`, sig(vng), sig(vpmol, 2), ul(vng / vc)]]
    let dnaUl = vng / vc
    let pmolTotal = vpmol
    for (const [i, ins] of inserts.entries()) {
      const bp = num(ins.bp)
      const ratio = num(v.ratio) > 0 ? num(v.ratio) : bp < 200 ? 5 : fragments <= 3 ? 2 : 1
      const p = vpmol * ratio
      const ng = p * bp * 0.65
      const u = ng / num(ins.conc)
      dnaUl += u
      pmolTotal += p
      rows.push([ins.name?.trim() || `Insert ${i + 1}`, `${sig(bp)} bp, ${sig(ratio)}:1`, sig(ng), sig(p, 2), ul(u)])
    }

    const mix = R / 2
    const table = { columns: ['Fragment', 'Size and ratio', 'ng', 'pmol', 'µL'], rows }
    if (dnaUl > mix) {
      const fit = Math.max(1, Math.floor((vng * mix) / dnaUl))
      return fail(
        `The DNA comes to ${ul(dnaUl)} µL, more than the ${ul(mix)} µL left once the master mix is in a ${sig(R)} µL reaction. Use about ${fit} ng of vector (the inserts scale with it), more concentrated DNA, or a bigger reaction.`,
        { table },
      )
    }
    const water = mix - dnaUl
    const isGibson = str(v, 'kit') === 'gibson'
    const kit = isGibson ? 'Gibson Assembly master mix (2×)' : 'NEBuilder HiFi master mix (2×)'
    // NEB's published ranges: NEBuilder splits by fragment count, Gibson gives one range.
    const advice = isGibson ? [0.02, 0.5] : fragments <= 3 ? [0.03, 0.2] : [0.2, 0.5]
    const incubation = `${fragments <= 3 ? 15 : 60} min at 50 °C`
    const warnings: string[] = []
    if (pmolTotal < advice[0] || pmolTotal > advice[1]) {
      warnings.push(`Total DNA is ${sig(pmolTotal, 2)} pmol; NEB suggests ${advice[0]}–${advice[1]} pmol for ${fragments} fragments. Scale the vector amount to get there.`)
    }
    if (rows.some((r) => num(r[4]) < 0.5)) warnings.push('Some volumes are under 0.5 µL. Dilute that fragment, or scale the whole reaction up.')

    return {
      summary: `${ul(dnaUl)} µL DNA + ${ul(water)} µL water + ${ul(mix)} µL master mix`,
      rows: [
        { label: 'DNA in total', value: `${ul(dnaUl)} µL · ${sig(pmolTotal, 2)} pmol`, strong: true },
        { label: 'Water', value: `${ul(water)} µL`, strong: true },
        { label: kit, value: `${ul(mix)} µL`, strong: true },
        { label: 'Incubate', value: incubation, strong: true },
      ],
      table,
      warnings,
    }
  },
}

// ------------------------------------------------------------------ master mix

const MIX_UNITS = [
  { id: 'l', label: 'L', factor: 1 },
  { id: 'ml', label: 'mL', factor: 1e-3 },
  { id: 'ul', label: 'µL', factor: 1e-6 },
  { id: 'nl', label: 'nL', factor: 1e-9 },
]

const mixFields: Field[] = [
  { key: 'reactions', label: 'Number of reactions', kind: 'number', count: true, default: '12' },
  { key: 'excess', label: 'Extra mix to make', kind: 'number', default: '10', unit: '%', hint: 'So the last tube is not short' },
  { key: 'unit', label: 'Volumes are in', kind: 'select', default: 'ul', options: MIX_UNITS.map((u) => ({ id: u.id, label: u.label })) },
  {
    key: 'components',
    label: 'Components',
    kind: 'list',
    addLabel: 'Add component',
    max: 20,
    default: [
      { name: 'Buffer', ul: '2' },
      { name: 'Enzyme', ul: '0.5' },
      { name: 'Water', ul: '7.5' },
    ],
    item: [
      { key: 'name', label: 'Component', kind: 'text', default: '' },
      { key: 'ul', label: 'Volume per reaction', kind: 'number', default: '1' },
    ],
  },
]

export const masterMix: CalcDef = {
  id: 'master_mix',
  label: 'Master mix',
  blurb: 'Any mix, in the units you work in, scaled to the number of reactions plus extra.',
  fields: mixFields,
  compute(v) {
    const n = num(v.reactions)
    const ex = 1 + (num(v.excess) || 0) / 100
    const u = MIX_UNITS.find((x) => x.id === str(v, 'unit')) ?? MIX_UNITS[2]
    const comps = rowsOf(v, 'components').filter((c) => c.name?.trim() || num(c.ul) > 0)
    if (!(n > 0)) return fail('Enter the number of reactions.')
    if (!comps.length) return fail('Add at least one component.')
    for (const [i, c] of comps.entries()) if (!(num(c.ul) >= 0)) return fail(`Enter the volume of component ${i + 1}.`)
    const k = n * ex
    // Everything in litres, then shown in whichever unit keeps the numbers readable.
    const litres = comps.map((c) => num(c.ul) * u.factor)
    const per = litres.reduce((a, x) => a + x, 0)
    const one = pickUnit([...litres, per])
    const all = pickUnit([...litres.map((x) => x * k), per * k])
    return {
      summary: `${one.show(per)} ${one.unit} per reaction, ${all.show(per * k)} ${all.unit} in total for ${sig(n)} reactions`,
      rows: [
        { label: 'Per reaction', value: `${one.show(per)} ${one.unit}`, strong: true },
        { label: `Total (${sig(n)} reactions plus ${sig((ex - 1) * 100)} %)`, value: `${all.show(per * k)} ${all.unit}`, strong: true },
      ],
      table: {
        columns: ['Component', `1 reaction (${one.unit})`, `${sig(n)} reactions (${all.unit})`],
        rows: comps.map((c, i) => [c.name?.trim() || 'Component', one.show(litres[i]), all.show(litres[i] * k)]),
        total: ['Total', one.show(per), all.show(per * k)],
      },
      warnings: litres.some((x) => x > 0 && x < 0.5e-6) ? ['Some components are under 0.5 µL per reaction, which is hard to pipette. A pre-dilution helps.'] : [],
    }
  },
}
