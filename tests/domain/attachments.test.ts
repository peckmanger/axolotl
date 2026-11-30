import { attachmentName, attachmentPath, attachmentRow, guessKind, nextUploadNumber, toAttachment, type Attachment } from '../../src/domain/attachments'
import { BadPathError, checkPath, MAX_BINARY_BYTES } from '../../src/storage/folder/folderStore'

const base: Attachment = {
  id: 'a1',
  experiment_ref: 'x1',
  project_id: 'p1',
  file_name: '0001-0000-0002-20261130-001-blot-raw.png',
  original_name: 'Blot raw.PNG',
  mime: 'image/png',
  bytes: 2048,
  kind: 'blot',
  caption: null,
  marks: [],
  added_at: '2026-11-30T10:00:00.000Z',
}

describe('attachment names', () => {
  it('put the code, the date and an upload number in front of the original', () => {
    expect(attachmentName('0001-0000-0002', '2026-11-30', 1, 'Blot raw.PNG')).toBe('0001-0000-0002-20261130-001-blot-raw.png')
    expect(attachmentName('0001-0000-0002', '2026-11-30', 42, 'gel (2).tiff')).toBe('0001-0000-0002-20261130-042-gel-2.tiff')
    // Nothing a folder would refuse, however the file was named.
    expect(attachmentName('0001', '2026-11-30', 7, '../../etc/passwd.png')).toBe('0001-20261130-007-etc-passwd.png')
  })

  it('count on from the highest number already used', () => {
    expect(nextUploadNumber([])).toBe(1)
    expect(nextUploadNumber([base, { ...base, file_name: '0001-0000-0002-20261130-004-gel.png' }])).toBe(5)
  })

  it('guess what the picture is from its name', () => {
    expect(guessKind('WB_hsp70.png')).toBe('blot')
    expect(guessKind('agarose-gel-3.jpg')).toBe('gel')
    expect(guessKind('colony count day 2.heic')).toBe('plate')
    expect(guessKind('microscope.png')).toBe('image')
    expect(guessKind('notes.pdf')).toBe('file')
  })

  it('survives a round trip, and refuses nonsense marks', () => {
    const marks = [
      { id: 'm1', type: 'band', x: 0.5, y: 0.4, w: 0.2, h: 0.1, text: '70 kDa' },
      { id: 'm2', type: 'nonsense', x: 9, y: -3, text: 'x' },
    ]
    const back = toAttachment(attachmentRow({ ...base, marks: marks as Attachment['marks'] }))
    expect(back.marks[0]).toMatchObject({ type: 'band', w: 0.2, text: '70 kDa' })
    expect(back.marks[1]).toMatchObject({ type: 'label', x: 1, y: 0 })
    expect(toAttachment({ id: 'z' }).kind).toBe('file')
  })
})

describe('where an attachment may go', () => {
  it('only attachments/files, and only the kinds of file Axolotl attaches', () => {
    expect(checkPath(attachmentPath(base), 'binary')).toEqual(['attachments', 'files', base.file_name])
    expect(() => checkPath('attachments/files/evil.svg', 'binary')).toThrow(BadPathError)
    expect(() => checkPath('attachments/files/evil.html', 'binary')).toThrow(BadPathError)
    expect(() => checkPath('projects/sneak.png', 'binary')).toThrow(BadPathError)
    expect(() => checkPath('attachments/files/../../out.png', 'binary')).toThrow(BadPathError)
    // And an image can never go through the path checks used for records.
    expect(() => checkPath(attachmentPath(base), 'file')).toThrow(BadPathError)
    expect(MAX_BINARY_BYTES).toBe(25 * 1024 * 1024)
  })
})
