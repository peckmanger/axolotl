import { newModule } from '../../src/domain/modules'
import { allFolders, filterTemplates, groupTemplates, newProtocol, nextDraft, normaliseFolder, sortTemplates, parseTags, toVersion, versionRow } from '../../src/domain/protocols'
import { compareCodes, nextExperimentCode, nextProjectCode, projectTree, subtreeIds, toProject } from '../../src/domain/projects'

let n = 0
const id = () => `id-${n++}`

describe('protocol versions', () => {
  it('a locked protocol is edited as a new draft version, never in place', () => {
    const v1 = { ...newProtocol('Sorbitol sync', 'Culture', id), modules: [newModule('timer')], locked: true }
    let [t] = groupTemplates([v1])
    expect(t.runnable?.id).toBe(v1.id)
    expect(t.draft).toBeNull()
    const v2 = nextDraft(t, id)
    expect(v2).toMatchObject({ template_id: v1.template_id, version_no: 2, locked: false, name: 'Sorbitol sync' })
    expect(v2.modules).toEqual(v1.modules)
    expect(v2.modules).not.toBe(v1.modules)
    ;[t] = groupTemplates([v1, v2])
    expect(t.draft?.id).toBe(v2.id)
    expect(t.runnable?.id).toBe(v1.id)
    expect(() => nextDraft(t, id)).toThrow(/already has a draft/)
  })

  it('deleted versions are left out', () => {
    const v = { ...newProtocol('Gone', null, id), deleted_at: '2026-01-01' }
    expect(groupTemplates([v])).toEqual([])
  })

  it('rows hold only columns the database has', () => {
    expect(Object.keys(versionRow(newProtocol('x', null, id))).sort()).toEqual(['deleted_at', 'folder', 'id', 'locked', 'modules', 'name', 'schema_version', 'tags', 'template_id', 'version_no'])
  })

  it('reads older files with missing fields', () => {
    expect(toVersion({ id: 'v1', name: 'Old', modules: [{ type: 'timer', minutes: 10 }] })).toMatchObject({ template_id: 'v1', version_no: 1, tags: [], modules: [], locked: false })
  })
})

describe('folders and tags', () => {
  const t = groupTemplates([
    { ...newProtocol('Q5 PCR', 'Cloning/PCR', id), tags: ['pcr', 'q5'] },
    { ...newProtocol('Gibson', 'Cloning', id), tags: ['cloning'] },
    { ...newProtocol('Giemsa', null, id), tags: [] },
  ])
  it('tidies folder paths and tags', () => {
    expect(normaliseFolder(' Cloning / PCR /')).toBe('Cloning/PCR')
    expect(normaliseFolder(' / ')).toBeNull()
    expect(parseTags('PCR, q5 ,, pcr')).toEqual(['pcr', 'q5'])
  })
  it('lists parent folders too', () => {
    expect(allFolders(t)).toEqual(['Cloning', 'Cloning/PCR'])
  })
  it('a folder shows its subfolders; tags and search narrow it', () => {
    const names = (f: Parameters<typeof filterTemplates>[1]) => filterTemplates(t, f).map((x) => x.latest.name)
    expect(names({ folder: 'Cloning', tags: [], search: '' })).toEqual(['Gibson', 'Q5 PCR'])
    expect(names({ folder: '', tags: [], search: '' })).toEqual(['Giemsa'])
    expect(names({ folder: null, tags: ['q5'], search: '' })).toEqual(['Q5 PCR'])
    expect(names({ folder: null, tags: [], search: 'gib' })).toEqual(['Gibson'])
  })
})

describe('codes', () => {
  it('projects count up and deleted codes are not reused', () => {
    expect(nextProjectCode([])).toBe('0001')
    expect(nextProjectCode([{ code: '0001' }, { code: '0003' }, { code: 'x' }])).toBe('0004')
  })
  it('experiments are numbered inside their project', () => {
    expect(nextExperimentCode('0002', [])).toBe('0002-0000-0001')
    expect(nextExperimentCode('0002', [{ code: '0002-0000-0009' }, { code: '0012-0000-0040' }])).toBe('0002-0000-0010')
  })
  it('sub-projects count up under their parent', () => {
    const all = [{ code: '0001' }, { code: '0001-0001' }, { code: '0001-0002' }, { code: '0001-0002-0001' }, { code: '0002' }]
    expect(nextProjectCode(all, { code: '0001' })).toBe('0001-0003')
    expect(nextProjectCode(all, { code: '0001-0002' })).toBe('0001-0002-0002')
    expect(nextProjectCode(all)).toBe('0003')
    expect(nextExperimentCode('0001-0002', [{ code: '0001-0002-0004' }])).toBe('0001-0002-0005')
  })
  it('projects form a tree', () => {
    const p = (id: string, code: string, parent_id: string | null = null) => toProject({ id, code, parent_id, name: id })
    const list = [p('b', '0002'), p('a1', '0001-0001', 'a'), p('a', '0001'), p('a11', '0001-0001-0001', 'a1')]
    expect(projectTree(list).map((x) => `${x.project.code}@${x.depth}`)).toEqual(['0001@0', '0001-0001@1', '0001-0001-0001@2', '0002@0'])
    expect([...subtreeIds(list, 'a')].sort()).toEqual(['a', 'a1', 'a11'])
  })
  it('codes sort as numbers', () => {
    expect(['10', '2', '1-10', '1-2', '1', '1.10', '1.2'].sort(compareCodes)).toEqual(['1', '1-2', '1.2', '1-10', '1.10', '2', '10'])
  })
})

describe('library sort and filter', () => {
  const t = (name: string, opts: { folder?: string | null; locked?: boolean; draft?: boolean; steps?: number } = {}) => {
    const v = (no: number, locked: boolean) => ({
      id: `${name}-${no}`,
      template_id: name,
      version_no: no,
      name,
      folder: opts.folder ?? null,
      tags: [],
      modules: Array.from({ length: opts.steps ?? 1 }, (_, i) => ({ id: `${name}-m${i}`, type: 'text' as const, body: '' })),
      schema_version: 1,
      locked,
    })
    const versions = [...(opts.locked ? [v(1, true)] : []), ...(opts.draft ? [v(opts.locked ? 2 : 1, false)] : [])]
    const latest = versions[versions.length - 1]
    return { templateId: name, latest, runnable: versions.find((x) => x.locked) ?? null, draft: latest.locked ? null : latest, versions, archived: false }
  }

  const ready = t('Bravo', { locked: true, steps: 3 })
  const drafting = t('alpha', { locked: true, draft: true, folder: 'Cloning', steps: 1 })
  const fresh = t('Charlie', { draft: true, steps: 7 })
  const all = [ready, drafting, fresh]

  it('sorts by name, folder, length and readiness', () => {
    expect(sortTemplates(all, 'name').map((x) => x.templateId)).toEqual(['alpha', 'Bravo', 'Charlie'])
    expect(sortTemplates(all, 'folder')[0].templateId).toBe('alpha')
    expect(sortTemplates(all, 'steps').map((x) => x.templateId)).toEqual(['Charlie', 'Bravo', 'alpha'])
    expect(sortTemplates(all, 'state').map((x) => x.templateId)).toEqual(['alpha', 'Bravo', 'Charlie'])
  })
  it('filters to what can be run, and to what is still being written', () => {
    expect(filterTemplates(all, { folder: null, tags: [], search: '', state: 'ready' }).map((x) => x.templateId).sort()).toEqual(['Bravo', 'alpha'])
    expect(filterTemplates(all, { folder: null, tags: [], search: '', state: 'draft' }).map((x) => x.templateId).sort()).toEqual(['Charlie', 'alpha'])
    expect(filterTemplates(all, { folder: null, tags: [], search: '' })).toHaveLength(3)
  })
})
