import { applyEdit, TOOLS } from '../../src/notes/Editor'
import { toPlainText, toPrintHtml } from '../../src/export/render'
import { plainText, safeHref } from '../../src/notes/RichText'
import { filterNotes, groupNotes, newNote, noteRow, notePreview, noteTitle, parseNoteTags, sortNotes, toNote } from '../../src/domain/notes'

const note = (p: Parameters<typeof newNote>[0]) => newNote(p, () => `n${Math.random().toString(36).slice(2)}`)

describe('notes', () => {
  it('survives a round trip through a row', () => {
    const n = note({ title: ' Sorbitol ', body: '# Hi', tags: ['pcr'], category: 'Idea', pinned: true, due: '2026-12-01' })
    const back = toNote(noteRow(n))
    expect(back).toMatchObject({ title: 'Sorbitol', body: '# Hi', tags: ['pcr'], category: 'Idea', pinned: true, due: '2026-12-01' })
    expect(toNote({ id: 'x' })).toMatchObject({ title: '', body: '', tags: [], pinned: false, category: null })
  })

  it('tags are lower case, de-duplicated, and keep no hashes', () => {
    expect(parseNoteTags('#PCR, pcr  3D7,,#q5')).toEqual(['pcr', '3d7', 'q5'])
  })

  it('a note with no title is known by its first real line', () => {
    const n = note({ body: '## Thursday\n- [ ] **thaw** the cells\n| a | b |' })
    expect(notePreview(n)).toBe('Thursday · thaw the cells · a | b')
    expect(noteTitle(n)).toContain('Thursday')
    expect(noteTitle(note({}))).toBe('Untitled note')
  })

  it('filters by search, category, project and tags', () => {
    const a = note({ title: 'Gel ran short', category: 'Result', project_id: 'p1', tags: ['gel'] })
    const b = note({ title: 'Order Q5', category: 'Admin', tags: ['gel', 'order'] })
    const all = [a, b]
    expect(filterNotes(all, { search: 'q5', category: 'all', project: 'all', tags: [] })).toEqual([b])
    expect(filterNotes(all, { search: '', category: 'Result', project: 'all', tags: [] })).toEqual([a])
    expect(filterNotes(all, { search: '', category: 'all', project: 'none', tags: [] })).toEqual([b])
    expect(filterNotes(all, { search: '', category: 'all', project: 'p1', tags: [] })).toEqual([a])
    expect(filterNotes(all, { search: '', category: 'all', project: 'all', tags: ['gel', 'order'] })).toEqual([b])
  })

  it('sorts by edit time, title and due date, with undated notes last', () => {
    const a = note({ title: 'Beta', edited_at: '2026-11-01T00:00:00.000Z', due: '2026-12-02' })
    const b = note({ title: 'alpha', edited_at: '2026-11-20T00:00:00.000Z' })
    const c = note({ title: 'Gamma', edited_at: '2026-11-10T00:00:00.000Z', due: '2026-12-01' })
    const names = (l: ReturnType<typeof sortNotes>) => l.map((n) => n.title)
    expect(names(sortNotes([a, b, c], 'recent'))).toEqual(['alpha', 'Gamma', 'Beta'])
    expect(names(sortNotes([a, b, c], 'title'))).toEqual(['alpha', 'Beta', 'Gamma'])
    expect(names(sortNotes([a, b, c], 'due'))).toEqual(['Gamma', 'Beta', 'alpha'])
  })

  it('groups by project and by due date', () => {
    const a = note({ title: 'a', project_id: 'p1', due: '2026-12-01' })
    const b = note({ title: 'b' })
    const byProject = groupNotes([a, b], 'project', () => '1 Knock-outs')
    expect(byProject.map((g) => [g.label, g.notes.length])).toEqual([
      ['1 Knock-outs', 1],
      ['No project', 1],
    ])
    expect(groupNotes([a, b], 'due').map((g) => g.label)).toEqual(['2026-12-01', 'No due date'])
    expect(groupNotes([a, b], 'none')).toHaveLength(1)
  })
})

describe('the editor', () => {
  const tool = (title: string) => TOOLS.find((t) => t.title === title)!.edit

  it('wraps a selection and leaves the caret inside when there is none', () => {
    expect(applyEdit('thaw the cells', 0, 4, tool('Bold'))).toMatchObject({ text: '**thaw** the cells', start: 2, end: 6 })
    const empty = applyEdit('', 0, 0, tool('Highlight'))
    expect(empty).toMatchObject({ text: '====', start: 2, end: 2 })
  })

  it('prefixes every selected line, and takes the prefix off again', () => {
    const on = applyEdit('one\ntwo', 0, 7, tool('List'))
    expect(on.text).toBe('- one\n- two')
    expect(applyEdit(on.text, 0, on.text.length, tool('List')).text).toBe('one\ntwo')
    expect(applyEdit('one\ntwo', 0, 7, tool('Numbered list')).text).toBe('1. one\n2. two')
    expect(applyEdit('careful', 0, 0, tool('Callout')).text).toBe('> [!warning] careful')
  })

  it('drops a table in on lines of its own', () => {
    const out = applyEdit('before', 6, 6, tool('Table'))
    expect(out.text.split('\n')[0]).toBe('before')
    expect(out.text).toContain('| Sample | Value |')
    expect(out.start).toBe(out.text.length)
  })
})

describe('plain text for an eLN', () => {
  it('takes the markup out but keeps the shape', () => {
    const md = ['# Day 1', 'Thaw **3D7** at ==37 °C==.', '> [!warning] Not above 37.', '- [x] thawed', '- [ ] counted', '---', '[1-0-1 Sync](/experiments/abc)', '[protocol](https://example.org/p)'].join('\n')
    expect(plainText(md)).toBe(
      ['DAY 1', 'Thaw 3D7 at 37 °C.', 'WARNING: Not above 37.', '[x] thawed', '[ ] counted', '----', '1-0-1 Sync', 'protocol (https://example.org/p)'].join('\n'),
    )
  })
})

describe('links in a note', () => {
  it('only follows targets that cannot run', () => {
    expect(safeHref('https://example.org/p')).toBe('https://example.org/p')
    expect(safeHref('  mailto:paul@example.org ')).toBe('mailto:paul@example.org')
    expect(safeHref('/experiments/abc')).toBe('/experiments/abc')
    for (const bad of ['javascript:alert(1)', 'JaVaScRiPt:alert(1)', 'java\nscript:alert(1)', 'data:text/html;base64,PHN2Zz4=', 'vbscript:x', 'file:///etc/passwd', 'http://', 'not a url'])
      expect(safeHref(bad)).toBeNull()
  })

  it('prints an unsafe one as text in every format', () => {
    const md = '[click me](javascript:alert(1))'
    expect(toPlainText({ title: 'n', meta: [], blocks: [{ kind: 'para', text: md }] })).toContain('click me (javascript:alert(1))')
    const html = toPrintHtml({ title: 'n', meta: [], blocks: [{ kind: 'para', text: md }] })
    expect(html).not.toContain('<a href="javascript')
    expect(html).toContain('click me')
  })
})
