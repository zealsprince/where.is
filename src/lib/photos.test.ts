import { describe, expect, it } from 'vitest'
import { photosByEntry, PILE, pileSpot, scatter, stackPrint, wallPrint } from './photos.ts'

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

  it('centres the pile\'s spread on its spot both ways', () => {
    for (let seed = 1; seed <= 50; seed++) {
      const { shift, rise, prints } = scatter(seed, 3)
      const xs = prints.map(print => print.x + shift)
      expect(Math.min(...xs) + Math.max(...xs)).toBeCloseTo(0)
      const ys = prints.map(print => print.y + rise)
      expect(Math.min(...ys) + Math.max(...ys)).toBeCloseTo(0)
    }
    expect(scatter(1, 1).shift).toBeCloseTo(0)
  })

  it('doesn\'t tilt every card\'s pile the same way', () => {
    const tilts = new Set(Array.from({ length: 20 }, (_, seed) => scatter(seed + 1, 1).prints[0].rotate.toFixed(1)))
    expect(tilts.size).toBeGreaterThan(15)
  })
})

describe('stackPrint', () => {
  it('lays the same print the same way every time', () => {
    expect(stackPrint(42, 1)).toEqual(stackPrint(42, 1))
  })

  it('keeps the top print nearly square and the ones under it leaning out', () => {
    for (let id = 1; id < 200; id++) {
      const top = stackPrint(id, 0)
      expect(top).toMatchObject({ x: 0, y: 0 })
      expect(Math.abs(top.rotate)).toBeLessThanOrEqual(1.5)
      expect(Math.abs(stackPrint(id, 1).rotate)).toBeGreaterThanOrEqual(3)
    }
  })

  it('keeps a print on its side as it moves up the stack', () => {
    const deep = stackPrint(7, 2)
    const shallow = stackPrint(7, 1)
    expect(Math.sign(deep.x)).toBe(Math.sign(shallow.x))
    expect(deep.x).toBeCloseTo(shallow.x * 2)
  })
})

describe('wallPrint', () => {
  it('hangs the same photo the same way every time, from a pin inside the top edge', () => {
    expect(wallPrint(42)).toEqual(wallPrint(42))

    for (let id = 1; id <= 200; id++) {
      const print = wallPrint(id)
      expect(print.pin).toBeGreaterThanOrEqual(12)
      expect(print.pin).toBeLessThanOrEqual(88)
      expect(print.pinY).toBeGreaterThanOrEqual(0.4)
      expect(print.pinY).toBeLessThanOrEqual(1.1)
      expect(Math.abs(print.rotate)).toBeLessThanOrEqual(7)
    }
  })

  it('pins most prints near the middle and some near a corner', () => {
    const cornered = Array.from({ length: 400 }, (_, id) => wallPrint(id + 1)).filter(print => print.pin < 35 || print.pin > 65)

    expect(cornered.length).toBeGreaterThan(40)
    expect(cornered.length).toBeLessThan(160)
  })

  it('swings some prints well to a side and leaves most nearly straight', () => {
    const swung = Array.from({ length: 400 }, (_, id) => wallPrint(id + 1)).filter(print => Math.abs(print.rotate) > 3)

    expect(swung.length).toBeGreaterThan(40)
    expect(swung.length).toBeLessThan(160)
  })
})

describe('pileSpot', () => {
  it('puts the pin in the upper part of the top print, away from its edges', () => {
    expect(pileSpot(7)).toEqual(pileSpot(7))

    for (let seed = 1; seed <= 200; seed++) {
      const { x, y } = pileSpot(seed)
      expect(x).toBeGreaterThanOrEqual(20)
      expect(x).toBeLessThanOrEqual(80)
      expect(y).toBeGreaterThanOrEqual(6)
      expect(y).toBeLessThanOrEqual(30)
    }
  })
})
