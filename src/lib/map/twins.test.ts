import { describe, expect, it } from 'vitest'
import { twinsOf } from './twins.ts'

function line(from: [number, number], to: [number, number], steps = 10) {
  return Array.from({ length: steps + 1 }, (_, index) => ({
    lat: from[0] + (to[0] - from[0]) * index / steps,
    lng: from[1] + (to[1] - from[1]) * index / steps,
  }))
}

const hamburg: [number, number] = [53.55, 10.0]
const berlin: [number, number] = [52.52, 13.4]
const munich: [number, number] = [48.14, 11.58]

describe('twinsOf', () => {
  it('joins the same line one way and the other, by the same way of travel', () => {
    expect(twinsOf([
      {
        exact: true,
        mode: 'train',
        path: line(hamburg, berlin),
      },
      {
        exact: true,
        mode: 'train',
        path: line(berlin, hamburg, 7),
      },
      {
        exact: true,
        mode: 'road',
        path: line(hamburg, berlin),
      },
      {
        exact: true,
        mode: 'train',
        path: line(berlin, munich),
      },
    ])).toEqual([0, 0, 2, 3])
  })

  it('leaves a hanging string and a path that only shares its ends alone', () => {
    const detour = [
      ...line(hamburg, munich, 5),
      ...line(munich, berlin, 5).slice(1),
    ]

    expect(twinsOf([
      {
        exact: true,
        mode: 'train',
        path: line(hamburg, berlin),
      },
      { exact: true, mode: 'train', path: detour },
      { mode: 'flight' },
    ])).toEqual([0, 1, 2])
  })
})
