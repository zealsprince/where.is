import { describe, expect, it } from 'vitest'
import { createRope, isSettled, restingShape, restLength, ropeLength, setAnchors, setRestLength, step } from './rope.ts'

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
