// The built-in chemical shelf: common lab chemicals and biologicals with their
// molar masses, so the molarity calculator gets the MW by name instead of from
// the bottle. Your own reagents (with a molar mass) are searched alongside.
//
// Masses are g/mol for the form named (anhydrous unless a hydrate is given).
// Check the bottle when the form you have differs: a hydrate weighs more.
// Proteins and polymers are averages and are marked approximate.

import type { Reagent } from './reagents'

export interface Chemical {
  name: string
  mw: number
  formula?: string
  /** Other names it is searched by. */
  aka?: string[]
  /** An average (protein, polymer), not an exact molar mass. */
  approx?: boolean
  group: 'salt' | 'buffer' | 'reducing' | 'detergent' | 'sugar' | 'solvent' | 'gel' | 'dye' | 'inhibitor' | 'nucleotide' | 'amino acid' | 'antibiotic' | 'antimalarial' | 'cell culture' | 'protein'
}

const c = (group: Chemical['group'], name: string, mw: number, formula?: string, aka?: string[], approx?: boolean): Chemical => ({ group, name, mw, ...(formula ? { formula } : {}), ...(aka ? { aka } : {}), ...(approx ? { approx } : {}) })

export const CHEMICALS: Chemical[] = [
  // salts, acids and bases
  c('salt', 'Sodium chloride', 58.44, 'NaCl', ['salt']),
  c('salt', 'Potassium chloride', 74.55, 'KCl'),
  c('salt', 'Magnesium chloride', 95.21, 'MgCl2'),
  c('salt', 'Magnesium chloride hexahydrate', 203.3, 'MgCl2·6H2O'),
  c('salt', 'Magnesium sulfate', 120.37, 'MgSO4'),
  c('salt', 'Magnesium sulfate heptahydrate', 246.47, 'MgSO4·7H2O', ['epsom salt']),
  c('salt', 'Magnesium acetate tetrahydrate', 214.45, 'Mg(OAc)2·4H2O'),
  c('salt', 'Calcium chloride', 110.98, 'CaCl2'),
  c('salt', 'Calcium chloride dihydrate', 147.01, 'CaCl2·2H2O'),
  c('salt', 'Sodium dihydrogen phosphate', 119.98, 'NaH2PO4', ['sodium phosphate monobasic']),
  c('salt', 'Sodium dihydrogen phosphate monohydrate', 137.99, 'NaH2PO4·H2O', ['sodium phosphate monobasic monohydrate']),
  c('salt', 'Disodium hydrogen phosphate', 141.96, 'Na2HPO4', ['sodium phosphate dibasic']),
  c('salt', 'Disodium hydrogen phosphate dihydrate', 177.99, 'Na2HPO4·2H2O'),
  c('salt', 'Disodium hydrogen phosphate heptahydrate', 268.07, 'Na2HPO4·7H2O'),
  c('salt', 'Potassium dihydrogen phosphate', 136.09, 'KH2PO4', ['potassium phosphate monobasic']),
  c('salt', 'Dipotassium hydrogen phosphate', 174.18, 'K2HPO4', ['potassium phosphate dibasic']),
  c('salt', 'Sodium bicarbonate', 84.01, 'NaHCO3', ['sodium hydrogen carbonate']),
  c('salt', 'Sodium carbonate', 105.99, 'Na2CO3'),
  c('salt', 'Sodium acetate', 82.03, 'NaOAc', ['NaAc']),
  c('salt', 'Sodium acetate trihydrate', 136.08, 'NaOAc·3H2O'),
  c('salt', 'Potassium acetate', 98.14, 'KOAc'),
  c('salt', 'Lithium chloride', 42.39, 'LiCl'),
  c('salt', 'Lithium acetate dihydrate', 102.02, 'LiOAc·2H2O'),
  c('salt', 'Ammonium sulfate', 132.14, '(NH4)2SO4'),
  c('salt', 'Ammonium chloride', 53.49, 'NH4Cl'),
  c('salt', 'Ammonium acetate', 77.08, 'NH4OAc'),
  c('salt', 'Ammonium bicarbonate', 79.06, 'NH4HCO3'),
  c('salt', 'Sodium sulfate', 142.04, 'Na2SO4'),
  c('salt', 'Sodium thiosulfate pentahydrate', 248.18, 'Na2S2O3·5H2O'),
  c('salt', 'Sodium citrate dihydrate', 294.1, 'Na3C6H5O7·2H2O', ['trisodium citrate']),
  c('salt', 'Citric acid', 192.12, 'C6H8O7'),
  c('salt', 'Citric acid monohydrate', 210.14, 'C6H8O7·H2O'),
  c('salt', 'Sodium hydroxide', 40.0, 'NaOH'),
  c('salt', 'Potassium hydroxide', 56.11, 'KOH'),
  c('salt', 'Hydrochloric acid', 36.46, 'HCl'),
  c('salt', 'Acetic acid', 60.05, 'CH3COOH', ['glacial acetic acid']),
  c('salt', 'Formic acid', 46.03, 'HCOOH'),
  c('salt', 'Trichloroacetic acid', 163.38, 'CCl3COOH', ['TCA']),
  c('salt', 'Trifluoroacetic acid', 114.02, 'CF3COOH', ['TFA']),
  c('salt', 'Boric acid', 61.83, 'H3BO3'),
  c('salt', 'Zinc chloride', 136.3, 'ZnCl2'),
  c('salt', 'Zinc sulfate heptahydrate', 287.56, 'ZnSO4·7H2O'),
  c('salt', 'Manganese chloride tetrahydrate', 197.91, 'MnCl2·4H2O'),
  c('salt', 'Copper sulfate pentahydrate', 249.69, 'CuSO4·5H2O'),
  c('salt', 'Cesium chloride', 168.36, 'CsCl', ['caesium chloride']),
  c('salt', 'Sodium azide', 65.01, 'NaN3'),
  c('salt', 'Sodium fluoride', 41.99, 'NaF'),
  c('salt', 'Sodium orthovanadate', 183.91, 'Na3VO4'),
  c('salt', 'Sodium metabisulfite', 190.11, 'Na2S2O5'),
  c('salt', 'Sodium nitrite', 69.0, 'NaNO2'),
  c('salt', 'Silver nitrate', 169.87, 'AgNO3'),
  c('salt', 'Sodium selenite', 172.94, 'Na2SeO3'),
  c('salt', 'Hydrogen peroxide', 34.01, 'H2O2'),
  c('salt', 'Sodium β-glycerophosphate pentahydrate', 306.11, undefined, ['beta-glycerophosphate', 'glycerol phosphate']),

  // buffers
  c('buffer', 'Tris base', 121.14, 'C4H11NO3', ['tris', 'trizma', 'THAM']),
  c('buffer', 'Tris hydrochloride', 157.6, 'C4H11NO3·HCl', ['tris-hcl', 'tris hcl']),
  c('buffer', 'HEPES', 238.3, 'C8H18N2O4S'),
  c('buffer', 'MOPS', 209.26, 'C7H15NO4S'),
  c('buffer', 'MES', 195.24, 'C6H13NO4S'),
  c('buffer', 'MES monohydrate', 213.25, 'C6H13NO4S·H2O'),
  c('buffer', 'PIPES', 302.37, 'C8H18N2O6S2'),
  c('buffer', 'Bis-Tris', 209.24, 'C8H19NO5'),
  c('buffer', 'Bicine', 163.17, 'C6H13NO4'),
  c('buffer', 'Tricine', 179.17, 'C6H13NO5'),
  c('buffer', 'CAPS', 221.32, 'C9H19NO3S'),
  c('buffer', 'Glycine', 75.07, 'C2H5NO2'),
  c('buffer', 'Imidazole', 68.08, 'C3H4N2'),
  c('buffer', 'Betaine', 117.15, 'C5H11NO2'),
  c('buffer', 'Urea', 60.06, 'CH4N2O'),
  c('buffer', 'Thiourea', 76.12, 'CH4N2S'),
  c('buffer', 'Guanidine hydrochloride', 95.53, 'CH5N3·HCl', ['GuHCl']),
  c('buffer', 'Guanidine thiocyanate', 118.16, 'CH5N3·HSCN', ['GITC', 'GuSCN']),

  // chelators and reducing agents
  c('reducing', 'EDTA', 292.24, 'C10H16N2O8', ['edta free acid']),
  c('reducing', 'EDTA disodium dihydrate', 372.24, 'Na2EDTA·2H2O', ['Na2EDTA', 'edta disodium']),
  c('reducing', 'EGTA', 380.35, 'C14H24N2O10'),
  c('reducing', 'DTT', 154.25, 'C4H10O2S2', ['dithiothreitol']),
  c('reducing', 'β-Mercaptoethanol', 78.13, 'C2H6OS', ['beta-mercaptoethanol', 'bme', '2-mercaptoethanol']),
  c('reducing', 'TCEP hydrochloride', 286.65, 'C9H15O6P·HCl', ['tcep']),
  c('reducing', 'Glutathione (reduced)', 307.32, 'C10H17N3O6S', ['GSH']),
  c('reducing', 'Ascorbic acid', 176.12, 'C6H8O6', ['vitamin C']),
  c('reducing', 'Iodoacetamide', 184.96, 'C2H4INO', ['IAA']),
  c('reducing', 'N-Ethylmaleimide', 125.13, 'C6H7NO2', ['NEM']),

  // detergents
  c('detergent', 'SDS', 288.38, 'C12H25NaO4S', ['sodium dodecyl sulfate', 'sodium lauryl sulfate']),
  c('detergent', 'CHAPS', 614.88, 'C32H58N2O7S'),
  c('detergent', 'Sodium deoxycholate', 414.55, 'C24H39NaO4', ['DOC']),
  c('detergent', 'Triton X-100', 625, undefined, ['triton'], true),
  c('detergent', 'Tween 20', 1228, undefined, ['polysorbate 20', 'tween-20'], true),
  c('detergent', 'NP-40 (Igepal CA-630)', 603, undefined, ['igepal', 'np40'], true),

  // sugars and polyols
  c('sugar', 'D-Glucose', 180.16, 'C6H12O6', ['dextrose', 'glucose']),
  c('sugar', 'Sucrose', 342.3, 'C12H22O11'),
  c('sugar', 'D-Sorbitol', 182.17, 'C6H14O6', ['sorbitol']),
  c('sugar', 'D-Mannitol', 182.17, 'C6H14O6', ['mannitol']),
  c('sugar', 'D-Galactose', 180.16, 'C6H12O6', ['galactose']),
  c('sugar', 'Maltose monohydrate', 360.31, 'C12H22O11·H2O'),
  c('sugar', 'Trehalose dihydrate', 378.33, 'C12H22O11·2H2O'),
  c('sugar', 'Glycerol', 92.09, 'C3H8O3', ['glycerin']),
  c('sugar', 'Glucosamine hydrochloride', 215.63, 'C6H13NO5·HCl', ['GlcN']),
  c('sugar', 'IPTG', 238.3, 'C9H18O5S'),
  c('sugar', 'X-gal', 408.63, 'C14H15BrClNO6'),
  c('sugar', 'ONPG', 301.25, 'C12H15NO8'),

  // solvents
  c('solvent', 'Ethanol', 46.07, 'C2H5OH', ['etoh']),
  c('solvent', 'Methanol', 32.04, 'CH3OH', ['meoh']),
  c('solvent', 'Isopropanol', 60.1, 'C3H8O', ['2-propanol', 'ipa']),
  c('solvent', 'DMSO', 78.13, 'C2H6OS', ['dimethyl sulfoxide']),
  c('solvent', 'Formamide', 45.04, 'CH3NO'),
  c('solvent', 'Formaldehyde', 30.03, 'CH2O', ['paraformaldehyde', 'pfa', 'formalin']),
  c('solvent', 'Glutaraldehyde', 100.12, 'C5H8O2'),
  c('solvent', 'Phenol', 94.11, 'C6H5OH'),
  c('solvent', 'Chloroform', 119.38, 'CHCl3'),
  c('solvent', 'Acetonitrile', 41.05, 'CH3CN'),
  c('solvent', 'DEPC', 162.14, 'C6H10O5', ['diethyl pyrocarbonate']),
  c('solvent', 'Ethanolamine', 61.08, 'C2H7NO'),

  // gels and blotting
  c('gel', 'Acrylamide', 71.08, 'C3H5NO'),
  c('gel', 'N,N′-Methylenebisacrylamide', 154.17, 'C7H10N2O2', ['bis-acrylamide', 'bis']),
  c('gel', 'Ammonium persulfate', 228.2, '(NH4)2S2O8', ['APS']),
  c('gel', 'TEMED', 116.21, 'C6H16N2'),
  c('gel', 'Luminol', 177.16, 'C8H7N3O2'),
  c('gel', 'TMB', 240.34, 'C16H20N2', ['3,3′,5,5′-tetramethylbenzidine']),
  c('gel', '4-Chloro-1-naphthol', 178.62, 'C10H7ClO'),
  c('gel', 'pNPP disodium hexahydrate', 371.14, undefined, ['p-nitrophenyl phosphate']),

  // dyes and stains
  c('dye', 'Bromophenol blue', 669.96, 'C19H10Br4O5S', ['bpb']),
  c('dye', 'Xylene cyanol FF', 538.61, 'C25H27N2NaO6S2'),
  c('dye', 'Orange G', 452.37, 'C16H10N2Na2O7S2'),
  c('dye', 'Coomassie Brilliant Blue R-250', 825.97, 'C45H44N3NaO7S2', ['coomassie r250']),
  c('dye', 'Coomassie Brilliant Blue G-250', 854.02, 'C47H48N3NaO7S2', ['coomassie g250']),
  c('dye', 'Ponceau S', 760.57, 'C22H12N4Na4O13S4'),
  c('dye', 'Ethidium bromide', 394.29, 'C21H20BrN3', ['etbr']),
  c('dye', 'DAPI dihydrochloride', 350.25, 'C16H15N5·2HCl', ['dapi']),
  c('dye', 'Hoechst 33342', 615.99, undefined, ['hoechst']),
  c('dye', 'Crystal violet', 407.98, 'C25H30ClN3', ['gentian violet']),
  c('dye', 'Trypan blue', 960.81, 'C34H24N6Na4O14S4'),
  c('dye', 'Phenol red sodium salt', 376.36, 'C19H13NaO5S', ['phenol red']),

  // protease and phosphatase inhibitors, drugs
  c('inhibitor', 'PMSF', 174.19, 'C7H7FO2S', ['phenylmethylsulfonyl fluoride']),
  c('inhibitor', 'AEBSF hydrochloride', 239.69, 'C8H10FNO2S·HCl', ['pefabloc']),
  c('inhibitor', 'Benzamidine hydrochloride', 156.61, 'C7H8N2·HCl'),
  c('inhibitor', 'Leupeptin hemisulfate', 475.59),
  c('inhibitor', 'Pepstatin A', 685.89, 'C34H63N5O9'),
  c('inhibitor', 'E-64', 357.41, 'C15H27N5O5'),
  c('inhibitor', 'Aprotinin', 6511.44, undefined, ['bpti'], true),
  c('inhibitor', 'MG-132', 475.62, 'C26H41N3O5'),
  c('inhibitor', 'Cycloheximide', 281.35, 'C15H23NO4', ['chx']),
  c('inhibitor', 'Actinomycin D', 1255.42, 'C62H86N12O16'),
  c('inhibitor', 'Hydroxyurea', 76.05, 'CH4N2O2'),
  c('inhibitor', 'Thymidine', 242.23, 'C10H14N2O5'),
  c('inhibitor', 'Nocodazole', 301.32, 'C14H11N3O3S'),
  c('inhibitor', 'Colchicine', 399.44, 'C22H25NO6'),
  c('inhibitor', 'Staurosporine', 466.53, 'C28H26N4O3'),
  c('inhibitor', 'Brefeldin A', 280.36, 'C16H24O4'),
  c('inhibitor', 'Rapamycin', 914.17, 'C51H79NO13', ['sirolimus', 'rapalog']),
  c('inhibitor', 'Dexamethasone', 392.46, 'C22H29FO5'),

  // nucleotides and cofactors
  c('nucleotide', 'ATP disodium salt', 551.14, 'C10H14N5Na2O13P3', ['atp']),
  c('nucleotide', 'NAD+', 663.43, 'C21H27N7O14P2', ['nad']),
  c('nucleotide', 'NADH disodium salt', 709.4, 'C21H27N7Na2O14P2', ['nadh']),
  c('nucleotide', 'Spermidine', 145.25, 'C7H19N3'),
  c('nucleotide', 'Biotin', 244.31, 'C10H16N2O3S', ['vitamin b7']),
  c('nucleotide', 'Folic acid', 441.4, 'C19H19N7O6'),

  // amino acids
  c('amino acid', 'L-Alanine', 89.09, 'C3H7NO2', ['ala']),
  c('amino acid', 'L-Arginine hydrochloride', 210.66, 'C6H14N4O2·HCl', ['arg']),
  c('amino acid', 'L-Asparagine monohydrate', 150.13, 'C4H8N2O3·H2O', ['asn']),
  c('amino acid', 'L-Aspartic acid', 133.1, 'C4H7NO4', ['asp']),
  c('amino acid', 'L-Cysteine', 121.16, 'C3H7NO2S', ['cys']),
  c('amino acid', 'L-Glutamic acid', 147.13, 'C5H9NO4', ['glu']),
  c('amino acid', 'L-Glutamine', 146.14, 'C5H10N2O3', ['gln']),
  c('amino acid', 'L-Histidine', 155.15, 'C6H9N3O2', ['his']),
  c('amino acid', 'L-Isoleucine', 131.17, 'C6H13NO2', ['ile']),
  c('amino acid', 'L-Leucine', 131.17, 'C6H13NO2', ['leu']),
  c('amino acid', 'L-Lysine hydrochloride', 182.65, 'C6H14N2O2·HCl', ['lys']),
  c('amino acid', 'L-Methionine', 149.21, 'C5H11NO2S', ['met']),
  c('amino acid', 'L-Phenylalanine', 165.19, 'C9H11NO2', ['phe']),
  c('amino acid', 'L-Proline', 115.13, 'C5H9NO2', ['pro']),
  c('amino acid', 'L-Serine', 105.09, 'C3H7NO3', ['ser']),
  c('amino acid', 'L-Threonine', 119.12, 'C4H9NO3', ['thr']),
  c('amino acid', 'L-Tryptophan', 204.23, 'C11H12N2O2', ['trp']),
  c('amino acid', 'L-Tyrosine', 181.19, 'C9H11NO3', ['tyr']),
  c('amino acid', 'L-Valine', 117.15, 'C5H11NO2', ['val']),

  // antibiotics and selection drugs
  c('antibiotic', 'Ampicillin sodium', 371.39, 'C16H18N3NaO4S', ['amp']),
  c('antibiotic', 'Carbenicillin disodium', 422.36, 'C17H16N2Na2O6S', ['carb']),
  c('antibiotic', 'Kanamycin sulfate', 582.58, undefined, ['kan']),
  c('antibiotic', 'Chloramphenicol', 323.13, 'C11H12Cl2N2O5', ['cam', 'cm']),
  c('antibiotic', 'Tetracycline hydrochloride', 480.9, 'C22H24N2O8·HCl', ['tet']),
  c('antibiotic', 'Anhydrotetracycline hydrochloride', 462.88, 'C22H22N2O7·HCl', ['atc']),
  c('antibiotic', 'Doxycycline hyclate', 1025.89, undefined, ['dox']),
  c('antibiotic', 'Spectinomycin dihydrochloride pentahydrate', 495.35, undefined, ['spec']),
  c('antibiotic', 'Streptomycin sulfate', 1457.38, undefined, ['strep']),
  c('antibiotic', 'Penicillin G sodium', 356.37, 'C16H17N2NaO4S', ['pen']),
  c('antibiotic', 'Rifampicin', 822.94, 'C43H58N4O12', ['rifampin']),
  c('antibiotic', 'Erythromycin', 733.93, 'C37H67NO13'),
  c('antibiotic', 'Nalidixic acid', 232.24, 'C12H12N2O3'),
  c('antibiotic', 'Hygromycin B', 527.52, 'C20H37N3O13', ['hyg']),
  c('antibiotic', 'Puromycin dihydrochloride', 544.43, 'C22H29N7O5·2HCl', ['puro']),
  c('antibiotic', 'Blasticidin S hydrochloride', 458.9, 'C17H26N8O5·HCl', ['bsd', 'blasticidin']),
  c('antibiotic', 'G418 disulfate', 692.7, undefined, ['geneticin', 'neomycin']),

  // antimalarials
  c('antimalarial', 'Chloroquine diphosphate', 515.86, 'C18H26ClN3·2H3PO4', ['cq', 'chloroquine']),
  c('antimalarial', 'Artemisinin', 282.33, 'C15H22O5'),
  c('antimalarial', 'Dihydroartemisinin', 284.35, 'C15H24O5', ['dha']),
  c('antimalarial', 'Pyrimethamine', 248.71, 'C12H13ClN4'),
  c('antimalarial', 'Atovaquone', 366.84, 'C22H19ClO3'),
  c('antimalarial', 'Mefloquine hydrochloride', 414.77, 'C17H16F6N2O·HCl'),
  c('antimalarial', 'Quinine hydrochloride dihydrate', 396.91, 'C20H24N2O2·HCl·2H2O', ['quinine']),

  // cell culture supplements
  c('cell culture', 'Hypoxanthine', 136.11, 'C5H4N4O'),
  c('cell culture', 'Sodium pyruvate', 110.04, 'C3H3NaO3', ['pyruvate']),
  c('cell culture', 'Sodium butyrate', 110.09, 'C4H7NaO2'),
  c('cell culture', 'Putrescine dihydrochloride', 161.07, 'C4H12N2·2HCl'),
  c('cell culture', 'Progesterone', 314.46, 'C21H30O2'),
  c('cell culture', 'β-Estradiol', 272.38, 'C18H24O2', ['estradiol', 'e2']),

  // proteins (averages)
  c('protein', 'BSA', 66430, undefined, ['bovine serum albumin', 'albumin'], true),
  c('protein', 'Lysozyme (hen egg white)', 14307, undefined, ['lysozyme'], true),
  c('protein', 'Ovalbumin', 44287, undefined, [], true),
  c('protein', 'IgG antibody', 150000, undefined, ['antibody', 'igg'], true),
  c('protein', 'Streptavidin (tetramer)', 52800, undefined, ['streptavidin'], true),
  c('protein', 'Insulin (human)', 5807.57, undefined, ['insulin'], true),
  c('protein', 'Trypsin', 23300, undefined, [], true),
  c('protein', 'RNase A', 13700, undefined, ['ribonuclease a'], true),
  c('protein', 'Proteinase K', 28900, undefined, [], true),
]

/** One search result for the molarity calculator: a built-in chemical or one of your reagents. */
export interface MwHit {
  name: string
  mw: number
  formula?: string
  approx?: boolean
  /** Where it came from: your shelf (a reagent id) or the built-in list. */
  source: { kind: 'shelf'; reagentId: string } | { kind: 'builtin' }
  detail?: string
}

function score(q: string, names: string[]): number {
  let best = -1
  for (const raw of names) {
    const n = raw.toLowerCase()
    const s = n === q ? 0 : n.startsWith(q) ? 1 : n.split(/[\s\-(),/·]+/).some((w) => w.startsWith(q)) ? 2 : n.includes(q) ? 3 : -1
    if (s >= 0 && (best < 0 || s < best)) best = s
  }
  return best
}

/**
 * Chemicals by name, formula or another name. Your own reagents with a molar
 * mass come first at the same match quality, since they are what is on your
 * shelf; a built-in entry with the same name as one of yours is left out.
 */
export function searchMw(query: string, reagents: Reagent[] = [], limit = 8): MwHit[] {
  const q = query.trim().toLowerCase()
  if (!q) return []
  const hits: { hit: MwHit; s: number; own: number }[] = []
  const mine = new Set<string>()
  for (const r of reagents) {
    if (r.deleted_at || !r.mw) continue
    mine.add(r.name.trim().toLowerCase())
    const s = score(q, [r.name, r.formula ?? '', r.catalogue_no ?? '', r.cas ?? ''].filter(Boolean))
    if (s >= 0)
      hits.push({
        s,
        own: 0,
        hit: { name: r.name, mw: r.mw, formula: r.formula ?? undefined, source: { kind: 'shelf', reagentId: r.id }, detail: [r.supplier, r.catalogue_no].filter(Boolean).join(' ') || 'on your shelf' },
      })
  }
  for (const ch of CHEMICALS) {
    if (mine.has(ch.name.toLowerCase())) continue
    const s = score(q, [ch.name, ch.formula ?? '', ...(ch.aka ?? [])].filter(Boolean))
    if (s >= 0) hits.push({ s, own: 1, hit: { name: ch.name, mw: ch.mw, formula: ch.formula, approx: ch.approx, source: { kind: 'builtin' }, detail: ch.group } })
  }
  return hits
    .sort((a, b) => a.s - b.s || a.own - b.own || a.hit.name.length - b.hit.name.length || a.hit.name.localeCompare(b.hit.name))
    .slice(0, limit)
    .map((x) => x.hit)
}
