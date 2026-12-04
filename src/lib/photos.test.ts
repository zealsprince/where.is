import { describe, expect, it } from 'vitest'
import { photosByEntry, PILE, scatter } from './photos.ts'

describe('photosByEntry', () => {
  it('gathers photos under their entries, keeping where each sits in the whole list', () => {
    const byEntry = photosByEntry([
      { id: 1, entryId: 7 },
      { id: 2, entryId: null },
      { id: 3, entryId: 7 },
      { id: 4, entryId: 9 },
    ])

    expect(byEntry.get(7)?.map(({ id, index }) => [id, index])).toEqual([
      [1, 0],
      [3, 2],
    ])
    expect(byEntry.get(9)?.map(({ index }) => index)).toEqual([3])
    expect(byEntry.has(2)).toBe(false)
  })
})

describe('scatter', () => {
  it('lays at most three prints, the top one where the pile sits', () => {
    expect(scatter(1, 1).prints).toHaveLength(1)
    expect(scatter(1, 12).prints).toHaveLength(PILE)

    const [top] = scatter(5, 3).prints
    expect(top.x).toBe(0)
    expect(top.y).toBe(0)
    expect(Math.abs(top.rotate)).toBeLessThanOrEqual(4)
  })

  it('gives a card the same pile every time', () => {
    expect(scatter(42, 3)).toEqual(scatter(42, 3))
  })

  it('pushes the prints underneath out to a side, so a corner shows', () => {
    for (let seed = 1; seed <= 50; seed++) {
      for (const print of scatter(seed, 3).prints.slice(1)) {
        expect(Math.abs(print.x)).toBeGreaterThanOrEqual(0.5)
        expect(Math.abs(print.rotate)).toBeGreaterThanOrEqual(3)
      }
    }
  })

  it('doesn\'t put every card\'s pile in the same place', () => {
    const shifts = new Set(Array.from({ length: 20 }, (_, seed) => scatter(seed + 1, 3).shift.toFixed(2)))
    const tilts = new Set(Array.from({ length: 20 }, (_, seed) => scatter(seed + 1, 1).prints[0].rotate.toFixed(1)))
    expect(shifts.size).toBeGreaterThan(15)
    expect(tilts.size).toBeGreaterThan(15)
  })
})
