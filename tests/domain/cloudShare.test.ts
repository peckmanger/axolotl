import { cloudSize, shareBytes, shareUsed } from '../../src/domain/cloudShare'

const MB = 1024 * 1024
const share = (admin: boolean, admins: number, members: number) => shareBytes(500, { admin, admins, members }) / MB

it('halves the plan between the admin and everybody else', () => {
  expect(share(true, 1, 0)).toBe(250)
  expect(share(true, 1, 3)).toBe(250)
  expect(share(false, 1, 1)).toBe(250)
  expect(share(false, 1, 2)).toBe(125)
  expect(share(false, 1, 3)).toBeCloseTo(83.33, 2)
  expect(share(true, 2, 2)).toBe(125)
})

it('writes sizes and percentages so that little does not look like nothing', () => {
  expect([0, 10, 40 * 1024, 3.2 * MB, (250 / 3) * MB, 250 * MB].map(cloudSize)).toEqual(['0 kB', '1 kB', '40 kB', '3.2 MB', '83 MB', '250 MB'])
  expect(shareUsed(0, 250 * MB)).toBe('0%')
  expect(shareUsed(40 * 1024, 250 * MB)).toBe('less than 1%')
  expect(shareUsed(300 * MB, 250 * MB)).toBe('120%')
})
