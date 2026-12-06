import { describe, expect, it } from 'vitest'
import { pathDetail } from './detail.ts'

// A wiggle along the equator, a thousandth of a degree up and down every hundredth
const wiggle = Array.from({ length: 300 }, (_, index) => ({
  lat: index % 2
    ? 0.001
    : 0,
  lng: index / 100,
}))

describe('path detail', () => {
  it('keeps every point when a pixel is smaller than the finest level', () => {
    expect(pathDetail(wiggle)(0.0001)).toBe(wiggle)
  })

  it('drops what a pixel would hide when zoomed out', () => {
    const coarse = pathDetail(wiggle)(1)

    expect(coarse.length).toBeLessThan(10)
    expect(coarse[0]).toEqual(wiggle[0])
    expect(coarse.at(-1)).toEqual(wiggle.at(-1))
  })

  it('works a level out once and hands back the same one after', () => {
    const detail = pathDetail(wiggle)

    expect(detail(1)).toBe(detail(1))
  })
})
