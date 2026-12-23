import paperUrl from './paper.pdf?url'
import { around, newMark, type PaperMark, type Rect } from '../domain/paperMarks'
import { newPaper, PAPER_SETTINGS_DEFAULTS, paperPath, paperRow, type Paper, type PaperMeta } from '../domain/papers'
import type { Storage } from '../storage/storage'
import type { Row } from '../storage/kinds'

// The demo's paper library (V2.31.0). The papers are real ones; what is said
// about them (relevance, comments, highlights) is made up. The one PDF holds
// only that paper's abstract, which is CC BY 4.0, and a page of things to try.

const id = (prefix: string, n: number | string) => `demo-${prefix}-${n}`

type Rest = Partial<Paper> & Pick<PaperMeta, 'type' | 'keywords'>
const paper = (key: string, title: string, authors: string, year: string, journal: string, abbrev: string, volume: string, issue: string, pages: string, doi: string, pmid: string, pmcid: string | null, rest: Rest): Paper =>
  newPaper(
    {
      title,
      authors: authors.split('; ').map((a) => ({ family: a.split(', ')[0], given: a.split(', ')[1] ?? '' })),
      year,
      journal,
      journal_abbrev: abbrev,
      volume,
      issue,
      pages,
      doi,
      pmid,
      pmcid,
    },
    { id: id('paper', key), ...rest },
  )

const PAPERS: Paper[] = [
  paper('ressurreicao', "Use of a highly specific kinase inhibitor for rapid, simple and precise synchronization of Plasmodium falciparum and Plasmodium knowlesi asexual blood-stage parasites", "Ressurreição, Margarida; Thomas, James A; Nofal, Stephanie D; Flueck, Christian; Moon, Robert W; Baker, David A; van Ooij, Christiaan", "2020", "PLoS ONE", "PLoS One", "15", "7", "e0235798", "10.1371/journal.pone.0235798", "32673324", "PMC7365400", { type: 'methods', relevance: 'high', status: 'reading', comments: "15 min window before egress. Try for the ring-stage assay.", keywords: ["Synchronization", "ML10"], folders: [id('project', 1), id('paper-folder', 1)] }),
  paper('ariey', "A molecular marker of artemisinin-resistant Plasmodium falciparum malaria", "Ariey, Frédéric; Witkowski, Benoit; Amaratunga, Chanaki; Beghain, Johann; Langlois, Anne-Claire; Khim, Nimol; Kim, Saorin; Duru, Valentine; Bouchier, Christiane; Ma, Laurence; Lim, Pharath; Leang, Rithea; Duong, Socheat; Sreng, Sokunthea; Suon, Seila; Chuor, Char Meng; Bout, Denis Mey; Ménard, Sandie; Rogers, William O; Genton, Blaise; Fandeur, Thierry; Miotto, Olivo; Ringwald, Pascal; Le Bras, Jacques; Berry, Antoine; Barale, Jean-Christophe; Fairhurst, Rick M; Benoit-Vical, Françoise; Mercereau-Puijalon, Odile; Ménard, Didier", "2014", "Nature", "Nature", "505", "7481", "50–55", "10.1038/nature12876", "24352242", "PMC5007947", { type: 'paper', relevance: 'high', status: 'done', comments: "First link between K13 mutations and resistance.", keywords: ["Kelch13", "Resistance"], folders: [id('project', 2)] }),
  paper('straimer', "K13-propeller mutations confer artemisinin resistance in Plasmodium falciparum clinical isolates", "Straimer, Judith; Gnädig, Nina F; Witkowski, Benoit; Amaratunga, Chanaki; Duru, Valentine; Ramadani, Arba Pramundita; Dacheux, Mélanie; Khim, Nimol; Zhang, Lei; Lam, Stephen; Gregory, Philip D; Urnov, Fyodor D; Mercereau-Puijalon, Odile; Benoit-Vical, Françoise; Fairhurst, Rick M; Ménard, Didier; Fidock, David A", "2015", "Science", "Science", "347", "6220", "428–431", "10.1126/science.1260867", "25502314", "PMC4349400", { type: 'paper', relevance: 'high', status: 'done', comments: null, keywords: ["Kelch13", "C580Y"], folders: [id('project', 2)] }),
  paper('lambros', "Synchronization of Plasmodium falciparum erythrocytic stages in culture", "Lambros, C; Vanderberg, J P", "1979", "The Journal of Parasitology", "J Parasitol", "65", "3", "418–420", "10.2307/3280287", "383936", null, { type: 'methods', relevance: 'medium', status: 'todo', comments: "The original sorbitol protocol.", keywords: ["Synchronization", "Sorbitol"], folders: [id('paper-folder', 1)] }),
  paper('ghorbal', "Genome editing in the human malaria parasite Plasmodium falciparum using the CRISPR-Cas9 system", "Ghorbal, Mehdi; Gorman, Molly; Macpherson, Cameron Ross; Martins, Rafael Miyazawa; Scherf, Artur; Lopez-Rubio, Jose-Juan", "2014", "Nature Biotechnology", "Nat Biotechnol", "32", "8", "819–821", "10.1038/nbt.2925", "24880488", null, { type: 'methods', relevance: 'medium', status: 'todo', comments: null, keywords: ["CRISPR"], folders: [id('project', 2)] }),
  paper('gibson', "Enzymatic assembly of DNA molecules up to several hundred kilobases", "Gibson, Daniel G; Young, Lei; Chuang, Ray-Yuan; Venter, J Craig; Hutchison, Clyde A; Smith, Hamilton O", "2009", "Nature Methods", "Nat Methods", "6", "5", "343–345", "10.1038/nmeth.1318", "19363495", null, { type: 'methods', relevance: 'medium', status: 'done', comments: "Cited in the Gibson protocol.", keywords: ["Gibson", "Cloning"], folders: [] }),
]
PAPERS[0].file = { name: 'ressurreicao-2020-demo.pdf', original: 'journal.pone.0235798.pdf', bytes: 86541 }

const highlight = (n: number, label: string, quote: string, rects: Rect[], text: string): PaperMark =>
  newMark('highlight', 1, around(rects), PAPER_SETTINGS_DEFAULTS.labels.find((l) => l.id === label)!, { id: id('mark', n), quote, rects, text })

const MARKS: PaperMark[] = [
  highlight(1, 'key', "egress and invasion of erythrocytes by the parasite are difficult to capture in an unsynchronized culture", [{"x": 0.44387, "y": 0.36589, "w": 0.40022, "h": 0.01463}, {"x": 0.25198, "y": 0.3843, "w": 0.3561, "h": 0.01463}], "Same problem as our 4 h window"),
  highlight(2, 'methods', "ML10, a highly specific inhibitor of the cGMP-dependent protein kinase (PKG) that arrests parasite growth approximately 15 minutes prior to egress", [{"x": 0.57939, "y": 0.48467, "w": 0.29303, "h": 0.01463}, {"x": 0.25198, "y": 0.50308, "w": 0.6317, "h": 0.01463}, {"x": 0.25198, "y": 0.52149, "w": 0.16884, "h": 0.01463}], ""),
  highlight(3, 'result', "all parasites are within a window of development of several minutes, with a simple wash step", [{"x": 0.28431, "y": 0.5399, "w": 0.61271, "h": 0.01463}, {"x": 0.25198, "y": 0.55832, "w": 0.07236, "h": 0.01463}], ""),
  newMark('callout', 1, { x: 0.03, y: 0.33, w: 0.19, h: 0.05 }, PAPER_SETTINGS_DEFAULTS.labels[0], { id: id('mark', 4), text: 'This is why the rings were so spread in week 2', tip: { x: 0.442, y: 0.373 } }),
  newMark('comment', 1, { x: 0.03, y: 0.48, w: 0.19, h: 0.07 }, PAPER_SETTINGS_DEFAULTS.labels[1], { id: id('mark', 5), text: 'Ask whether anyone still has an ML10 stock.' }),
]

export function demoPapers(at: (daysAgo: number) => string): { kind: 'papers' | 'paper_folders' | 'paper_marks'; row: Row }[] {
  return [
    { kind: 'paper_folders', row: { id: id('paper-folder', 1), name: 'Parasite culture', parent_id: null, deleted_at: null } },
    ...PAPERS.map((p, i) => ({ kind: 'papers' as const, row: paperRow({ ...p, added_at: at(i * 3) }) as Row })),
    { kind: 'paper_marks', row: { id: PAPERS[0].id, marks: MARKS.map((m) => ({ ...m, at: at(0) })), deleted_at: null } },
  ]
}

/** The demo's folder lives in memory, so its one PDF is put there on every visit. */
export async function demoPdf(storage: Storage): Promise<void> {
  const res = await fetch(paperUrl)
  if (res.ok) await storage.folder.writeBinary(paperPath(PAPERS[0].file!), await res.blob())
}
