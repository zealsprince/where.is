import type { Rope } from './rope.ts'
import { describe, expect, it } from 'vitest'
import { createRope, distance, follow, isSettled, restingShape, setAnchors, setRestLength, step } from './rope.ts'

const restLength = (rope: Rope) => rope.segment * (rope.points.length - 1)

function ropeLength(rope: Rope) {
  let total = 0
  for (let index = 1; index < rope.points.length; index++)
    total += distance(rope.points[index - 1], rope.points[index])
  return total
}

const a = { x: 0, y: 0 }
const b = { x: 300, y: 0 }
const options = { gravity: 200, damping: 0.9, epsilon: 0.001 }

describe('createRope', () => {
  it('lays the points along the chord with the slack added to the rest length', () => {
    const rope = createRope(a, b, { segments: 10, slack: 0.1 })
    expect(rope.points).toHaveLength(11)
    expect(rope.points[5]).toEqual({ x: 150, y: 0 })
    expect(restLength(rope)).toBeCloseTo(330)
  })

  it('uses 14 segments and 6% slack by default', () => {
    const rope = createRope(a, b)
    expect(rope.points).toHaveLength(15)
    expect(restLength(rope)).toBeCloseTo(318)
  })

  it('starts unsettled so the first frame always steps', () => {
    expect(isSettled(createRope(a, b), 0.01)).toBe(false)
  })
})

describe('restingShape', () => {
  it('sags below the chord', () => {
    const rope = restingShape(createRope(a, b), 5000, options)
    const middle = rope.points[7]
    expect(middle.y).toBeGreaterThan(10)
    expect(middle.x).toBeCloseTo(150, 0)
  })

  it('keeps the length within 2% of the rest length', () => {
    const rope = restingShape(createRope(a, b), 5000, options)
    expect(Math.abs(ropeLength(rope) / restLength(rope) - 1)).toBeLessThan(0.02)
  })

  it('leaves the anchors where they were pinned', () => {
    const rope = restingShape(createRope(a, { x: 200, y: 80 }), 5000, options)
    expect(rope.points[0]).toEqual(a)
    expect(rope.points.at(-1)).toEqual({ x: 200, y: 80 })
  })

  it('settles', () => {
    const rope = restingShape(createRope(a, b), 5000, options)
    expect(isSettled(rope, options.epsilon)).toBe(true)
  })
})

describe('setAnchors', () => {
  it('unsettles a resting rope when an end moves', () => {
    const rope = restingShape(createRope(a, b), 5000, options)
    setAnchors(rope, a, { x: 320, y: 10 })
    expect(isSettled(rope, options.epsilon)).toBe(false)
    expect(rope.points.at(-1)).toEqual({ x: 320, y: 10 })
    step(rope, options)
    expect(isSettled(rope, options.epsilon)).toBe(false)
  })

  it('leaves a resting rope settled when the ends stay put', () => {
    const rope = restingShape(createRope(a, b), 5000, options)
    setAnchors(rope, a, b)
    expect(isSettled(rope, options.epsilon)).toBe(true)
  })
})

describe('setRestLength', () => {
  it('unsettles the rope and swings it to the new length', () => {
    const rope = restingShape(createRope(a, b), 5000, options)
    const before = rope.points[7].y
    setRestLength(rope, 360)
    expect(isSettled(rope, options.epsilon)).toBe(false)
    restingShape(rope, 5000, options)
    expect(rope.points[7].y).toBeGreaterThan(before)
  })
})

describe('follow', () => {
  const centre = { x: 150, y: 50 }

  it('leaves the middle where it was on a pan, so the string swings', () => {
    const rope = restingShape(createRope(a, b), 5000, options)
    const before = rope.points.map(point => ({ ...point }))
    follow(rope, { x: 40, y: 10 }, { x: 340, y: 10 }, centre)

    expect(rope.points[0]).toEqual({ x: 40, y: 10 })
    expect(rope.points.at(-1)).toEqual({ x: 340, y: 10 })
    for (let index = 1; index < 14; index++) {
      expect(rope.points[index].x).toBeCloseTo(before[index].x)
      expect(rope.points[index].y).toBeCloseTo(before[index].y)
    }
  })

  it('scales the middle with a zoom about the centre, keeping its shape', () => {
    const rope = restingShape(createRope(a, b), 5000, options)
    const zoom = (point: { x: number, y: number }) => ({ x: centre.x + (point.x - centre.x) / 4, y: centre.y + (point.y - centre.y) / 4 })
    const before = rope.points.map(zoom)
    follow(rope, zoom(a), zoom(b), centre)

    for (let index = 0; index < 15; index++) {
      expect(rope.points[index].x).toBeCloseTo(before[index].x)
      expect(rope.points[index].y).toBeCloseTo(before[index].y)
    }
  })

  it('keeps a rope from a close zoom on the canvas when the map zooms far out', () => {
    // A leg a million pixels long at street level, then the whole thing fits in 300 pixels
    const far = restingShape(createRope({ x: -500000, y: 0 }, { x: 500000, y: 0 }), 5000, options)
    follow(far, { x: 0, y: 50 }, { x: 300, y: 50 }, centre)

    for (const point of far.points) {
      expect(point.x).toBeGreaterThanOrEqual(-1)
      expect(point.x).toBeLessThanOrEqual(301)
      expect(Math.abs(point.y - 50)).toBeLessThan(100)
    }
  })

  it('changes nothing when the ends stay put', () => {
    const rope = restingShape(createRope(a, b), 5000, options)
    follow(rope, a, b, centre)
    expect(isSettled(rope, options.epsilon)).toBe(true)
  })
})
