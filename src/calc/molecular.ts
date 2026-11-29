import { num, sig, ul, vol } from './format'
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
  { key: 'resVol', label: 'Resolving volume per gel', kind: 'number', default: '5', unit: 'ml', hint: '1.0 mm mini gel is about 5 ml' },
  { key: 'stackVol', label: 'Stacking volume per gel', kind: 'number', default: '2', unit: 'ml' },
  { key: 'excess', label: 'Extra', kind: 'number', default: '10', unit: '%' },
  { key: 'stock', label: 'Acrylamide stock', kind: 'select', default: '30', options: ['30', '40'].map((x) => ({ id: x, label: `${x} % acrylamide/bis` })) },
  { key: 'resBuf', label: 'Resolving buffer stock (Tris pH 8.8)', kind: 'number', default: '4', unit: '×' },
  { key: 'stackBuf', label: 'Stacking buffer stock (Tris pH 6.8)', kind: 'number', default: '8', unit: '×' },
  { key: 'aps', label: '10 % APS', kind: 'number', default: '10', unit: 'µl per ml of gel' },
  { key: 'temed', label: 'TEMED', kind: 'number', default: '1', unit: 'µl per ml of gel' },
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
        columns: ['µl', `Resolving ${res} %`, `Stacking ${st} %`],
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

const POLYMERASES: Record<string, { label: string; buffer: string; bufferX: number; primerUM: number; enzymePer50: number; gc?: boolean }> = {
  q5: { label: 'Q5 High-Fidelity', buffer: 'Q5 reaction buffer', bufferX: 5, primerUM: 0.5, enzymePer50: 0.5 },
  q5gc: { label: 'Q5 + GC enhancer', buffer: 'Q5 reaction buffer', bufferX: 5, primerUM: 0.5, enzymePer50: 0.5, gc: true },
  onetaq: { label: 'OneTaq', buffer: 'OneTaq standard buffer', bufferX: 5, primerUM: 0.2, enzymePer50: 0.25 },
  taq: { label: 'Taq (ThermoPol)', buffer: 'ThermoPol buffer', bufferX: 10, primerUM: 0.2, enzymePer50: 0.25 },
}

const pcrFields: Field[] = [
  { key: 'polymerase', label: 'Polymerase', kind: 'select', default: 'q5', options: Object.entries(POLYMERASES).map(([id, p]) => ({ id, label: p.label })) },
  { key: 'reactions', label: 'Reactions', kind: 'number', default: '8' },
  { key: 'volume', label: 'Reaction volume', kind: 'number', default: '25', unit: 'µl' },
  { key: 'excess', label: 'Extra', kind: 'number', default: '10', unit: '%' },
  { key: 'primerStock', label: 'Primer stocks', kind: 'number', default: '10', unit: 'µM' },
  { key: 'primerFinal', label: 'Primer final', kind: 'number', default: '', unit: 'µM', placeholder: 'NEB default', hint: 'Empty uses the NEB default: Q5 0.5 µM, Taq and OneTaq 0.2 µM' },
  {
    key: 'template',
    label: 'Template',
    kind: 'select',
    default: 'plasmid',
    options: [
      { id: 'plasmid', label: 'Plasmid' },
      { id: 'genomic', label: 'Genomic DNA' },
      { id: 'colony', label: 'Colony or other, added by hand' },
    ],
  },
  { key: 'templateNg', label: 'Template per reaction', kind: 'number', default: '', unit: 'ng', placeholder: 'default', hint: 'Empty uses 5 ng plasmid or 100 ng genomic', showIf: (v) => v.template !== 'colony' },
  { key: 'templateConc', label: 'Template concentration', kind: 'number', default: '10', unit: 'ng/µl', showIf: (v) => v.template !== 'colony' },
]

export const pcrMix: CalcDef = {
  id: 'pcr',
  label: 'PCR master mix',
  blurb: 'Master mixes for Q5, OneTaq or Taq, with the template added per tube.',
  fields: pcrFields,
  notes: [
    'NEB conditions as of January 2025: 200 µM of each dNTP, Q5 0.02 U/µl, Taq and OneTaq 0.025 U/µl.',
    'Template defaults are 5 ng of plasmid or 100 ng of genomic DNA per reaction, and can be changed above.',
  ],
  compute(v) {
    const p = POLYMERASES[str(v, 'polymerase')] ?? POLYMERASES.q5
    const n = num(v.reactions)
    const V = num(v.volume)
    const ex = 1 + (num(v.excess) || 0) / 100
    const stock = num(v.primerStock)
    const final = num(v.primerFinal) > 0 ? num(v.primerFinal) : p.primerUM
    if (!(n > 0 && V > 0)) return fail('Enter the number of reactions and the reaction volume.')
    if (!(stock > 0)) return fail('Enter the primer stock concentration.')
    if (!(stock > final)) return fail('The primer stock must be stronger than the final primer concentration.')

    const byHand = v.template === 'colony'
    const templateNg = byHand ? 0 : num(v.templateNg) > 0 ? num(v.templateNg) : v.template === 'genomic' ? 100 : 5
    const templateUl = byHand ? 0 : templateNg / num(v.templateConc)
    if (!byHand && !(templateUl > 0)) return fail('Enter the template concentration.')

    const per: [string, number][] = [
      [`${p.bufferX}× ${p.buffer}`, V / p.bufferX],
      ['10 mM dNTPs', (V * 200) / 10000],
      [`Forward primer (${stock} µM)`, (V * final) / stock],
      [`Reverse primer (${stock} µM)`, (V * final) / stock],
    ]
    if (p.gc) per.push(['5× Q5 GC enhancer', V / 5])
    per.push([`${p.label} polymerase`, (V / 50) * p.enzymePer50])

    const used = per.reduce((a, [, x]) => a + x, 0)
    const water = V - used - templateUl
    if (water < 0) return fail(`The components come to more than ${sig(V)} µl. Use a more concentrated template or a bigger reaction.`)
    per.unshift(['Water', water])

    const k = n * ex
    const mmPer = V - templateUl
    return {
      summary: `${ul(mmPer)} µl master mix per tube${templateUl ? ` + ${ul(templateUl)} µl template` : ', template by hand'}`,
      rows: [
        { label: 'Master mix per tube', value: `${ul(mmPer)} µl`, strong: true },
        { label: 'Master mix in total', value: `${ul(mmPer * k)} µl`, strong: true },
        byHand ? { label: 'Template', value: 'added by hand (colony or other)' } : { label: `Template per tube (${sig(templateNg)} ng)`, value: `${ul(templateUl)} µl`, strong: true },
      ],
      table: {
        columns: ['Component', '1 reaction (µl)', `${sig(k)} reactions (µl)`],
        rows: per.map(([name, x]) => [name, ul(x), ul(x * k)]),
        total: ['Master mix', ul(mmPer), ul(mmPer * k)],
      },
      warnings: !byHand && templateUl < 0.5 ? ['Under 0.5 µl of template is hard to pipette. Dilute the template first.'] : [],
    }
  },
}

// ------------------------------------------------------------------ Gibson

const gibsonFields: Field[] = [
  {
    key: 'kit',
    label: 'Master mix',
    kind: 'select',
    default: 'hifi',
    options: [
      { id: 'hifi', label: 'NEBuilder HiFi (2×)' },
      { id: 'gibson', label: 'Gibson Assembly (2×)' },
    ],
  },
  { key: 'reaction', label: 'Reaction volume', kind: 'number', default: '20', unit: 'µl', hint: 'Half of it is master mix, so the DNA must fit in the other half' },
  { key: 'vectorBp', label: 'Vector length', kind: 'number', default: '5000', unit: 'bp' },
  { key: 'vectorNg', label: 'Vector amount', kind: 'number', default: '50', unit: 'ng', hint: 'NEB suggests 50–100 ng' },
  { key: 'vectorConc', label: 'Vector concentration', kind: 'number', default: '50', unit: 'ng/µl' },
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
      { key: 'conc', label: 'ng/µl', kind: 'number', default: '20' },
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
    'NEB: 0.03–0.2 pmol of DNA in total for 2–3 fragments, 0.2–0.5 pmol for 4–6.',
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
    const table = { columns: ['Fragment', 'Size and ratio', 'ng', 'pmol', 'µl'], rows }
    if (dnaUl > mix) {
      const fit = Math.max(1, Math.floor((vng * mix) / dnaUl))
      return fail(
        `The DNA comes to ${ul(dnaUl)} µl, more than the ${ul(mix)} µl left once the master mix is in a ${sig(R)} µl reaction. Use about ${fit} ng of vector (the inserts scale with it), more concentrated DNA, or a bigger reaction.`,
        { table },
      )
    }
    const water = mix - dnaUl
    const kit = str(v, 'kit') === 'gibson' ? 'Gibson Assembly master mix (2×)' : 'NEBuilder HiFi master mix (2×)'
    const advice = fragments <= 3 ? [0.03, 0.2] : [0.2, 0.5]
    const warnings: string[] = []
    if (pmolTotal < advice[0] || pmolTotal > advice[1]) {
      warnings.push(`Total DNA is ${sig(pmolTotal, 2)} pmol; NEB suggests ${advice[0]}–${advice[1]} pmol for ${fragments} fragments. Scale the vector amount to get there.`)
    }
    if (rows.some((r) => num(r[4]) < 0.5)) warnings.push('Some volumes are under 0.5 µl. Dilute that fragment, or scale the whole reaction up.')

    return {
      summary: `${ul(dnaUl)} µl DNA + ${ul(water)} µl water + ${ul(mix)} µl master mix`,
      rows: [
        { label: 'DNA in total', value: `${ul(dnaUl)} µl · ${sig(pmolTotal, 2)} pmol`, strong: true },
        { label: 'Water', value: `${ul(water)} µl`, strong: true },
        { label: kit, value: `${ul(mix)} µl`, strong: true },
      ],
      table,
      warnings,
    }
  },
}

// ------------------------------------------------------------------ master mix

const mixFields: Field[] = [
  { key: 'reactions', label: 'Reactions', kind: 'number', default: '12' },
  { key: 'excess', label: 'Extra', kind: 'number', default: '10', unit: '%' },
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
      { key: 'ul', label: 'µl per reaction', kind: 'number', default: '1' },
    ],
  },
]

export const masterMix: CalcDef = {
  id: 'master_mix',
  label: 'Master mix',
  blurb: 'Any mix, scaled to the number of reactions plus extra.',
  fields: mixFields,
  compute(v) {
    const n = num(v.reactions)
    const ex = 1 + (num(v.excess) || 0) / 100
    const comps = rowsOf(v, 'components').filter((c) => c.name?.trim() || num(c.ul) > 0)
    if (!(n > 0)) return fail('Enter the number of reactions.')
    if (!comps.length) return fail('Add at least one component.')
    for (const [i, c] of comps.entries()) if (!(num(c.ul) >= 0)) return fail(`Enter the volume of component ${i + 1}.`)
    const k = n * ex
    const per = comps.reduce((a, c) => a + num(c.ul), 0)
    return {
      summary: `${ul(per)} µl per reaction, ${ul(per * k)} µl in total for ${sig(n)} reactions`,
      rows: [
        { label: 'Per reaction', value: `${ul(per)} µl`, strong: true },
        { label: `Total (${sig(k)} reactions)`, value: `${ul(per * k)} µl`, strong: true },
      ],
      table: {
        columns: ['Component', '1 reaction (µl)', `${sig(k)} reactions (µl)`],
        rows: comps.map((c) => [c.name?.trim() || 'Component', ul(num(c.ul)), ul(num(c.ul) * k)]),
        total: ['Total', ul(per), ul(per * k)],
      },
      warnings: comps.some((c) => num(c.ul) > 0 && num(c.ul) < 0.5) ? ['Some components are under 0.5 µl per reaction, which is hard to pipette. A pre-dilution helps.'] : [],
    }
  },
}
