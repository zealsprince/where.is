import { describe, expect, it } from 'vitest'
import { headOffset, PIN_SHAPES } from './pins.ts'
import { headRect, placeLabels, sketchProjection } from './sketch.ts'

const padding = {
  top: 50,
  right: 40,
  bottom: 30,
  left: 40,
}

function overlaps(a: { x: number, y: number, width: number, height: number }, b: typeof a) {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height
}

describe('sketchProjection', () => {
  const points = [
    { lat: 41.1579, lng: -8.6291 },
    { lat: 40.2033, lng: -8.4103 },
    { lat: 38.7223, lng: -9.1393 },
  ]

  it('fits every point inside the padded box', () => {
    const project = sketchProjection(points, 800, 500, padding)
    for (const point of points.map(project)) {
      expect(point.x).toBeGreaterThanOrEqual(40 - 1e-9)
      expect(point.x).toBeLessThanOrEqual(760 + 1e-9)
      expect(point.y).toBeGreaterThanOrEqual(50 - 1e-9)
      expect(point.y).toBeLessThanOrEqual(470 + 1e-9)
    }
  })

  it('puts north at the top and fills the tighter side', () => {
    const [porto, , lisbon] = points.map(sketchProjection(points, 800, 500, padding))
    expect(porto.y).toBeCloseTo(50)
    expect(lisbon.y).toBeCloseTo(470)
  })

  it('keeps the southernmost point clear of extra room at the bottom', () => {
    const project = sketchProjection(points, 800, 500, { ...padding, bottom: padding.bottom + 90 })
    const [porto, , lisbon] = points.map(project)
    expect(porto.y).toBeCloseTo(50)
    expect(lisbon.y).toBeCloseTo(380)
  })

  it('squashes longitude by the cosine of the latitude', () => {
    const project = sketchProjection([
      { lat: 59, lng: 0 },
      { lat: 61, lng: 2 },
    ], 1000, 1000, { top: 0, right: 0, bottom: 0, left: 0 })
    const a = project({ lat: 59, lng: 0 })
    const b = project({ lat: 61, lng: 2 })
    expect((b.x - a.x) / (a.y - b.y)).toBeCloseTo(0.5, 2)
  })

  it('centres a single spot', () => {
    const project = sketchProjection([
      { lat: 10, lng: 10 },
      { lat: 10, lng: 10 },
    ], 800, 500, padding)
    expect(project({ lat: 10, lng: 10 })).toEqual({ x: 400, y: 260 })
  })
})

describe('headRect', () => {
  it('sits up and left of the needle tip', () => {
    const rect = headRect('main', { x: 100, y: 100 })
    const { head } = PIN_SHAPES.main
    expect(rect.width).toBe(head)
    expect(rect.x + head / 2).toBeLessThan(100)
    expect(rect.y + head).toBeLessThan(100)
  })

  it('sizes a someday pin between a day trip pin and a stop', () => {
    const rect = headRect('someday', { x: 100, y: 100 })
    const { head } = PIN_SHAPES.someday
    expect(rect.width).toBe(head)
    expect(rect.height).toBe(head)
    expect(head).toBeGreaterThan(PIN_SHAPES.minor.head)
    expect(head).toBeLessThan(PIN_SHAPES.main.head)
    expect(rect.y + head).toBeLessThan(100)
  })

  it('turns with the tilt around the tip', () => {
    const plain = headOffset('main', 0)
    const tilted = headOffset('main', 10)
    expect(Math.hypot(tilted.x, tilted.y)).toBeCloseTo(Math.hypot(plain.x, plain.y))
    expect(tilted.x).toBeGreaterThan(plain.x)
  })
})

describe('placeLabels', () => {
  const box = { width: 400, height: 300 }

  it('puts a label to the right of its head when there is room', () => {
    const anchor = { x: 100, y: 150 }
    const head = headRect('main', anchor)
    const [label] = placeLabels([
      { anchor, head, width: 80, height: 20 },
    ], box)
    expect(label.x).toBeGreaterThanOrEqual(head.x + head.width)
  })

  it('flips to the left near the right edge', () => {
    const anchor = { x: 380, y: 150 }
    const head = headRect('main', anchor)
    const [label] = placeLabels([
      { anchor, head, width: 80, height: 20 },
    ], box)
    expect(label.x + label.width).toBeLessThanOrEqual(head.x)
  })

  it('keeps crowded labels off every head and off each other', () => {
    const anchors = [
      { x: 150, y: 150 },
      { x: 175, y: 150 },
      { x: 160, y: 175 },
    ]
    const heads = anchors.map(anchor => headRect('main', anchor))
    const labels = placeLabels(anchors.map((anchor, index) => ({
      anchor,
      head: heads[index],
      width: 70,
      height: 20,
    })), box)
    for (const label of labels) {
      for (const head of heads)
        expect(overlaps(label, head)).toBe(false)
    }
    expect(overlaps(labels[0], labels[1])).toBe(false)
    expect(overlaps(labels[1], labels[2])).toBe(false)
    expect(overlaps(labels[0], labels[2])).toBe(false)
  })
})

describe('placeLabels with uneven coordinates', () => {
  it('still prefers the right side when it fits', () => {
    const anchor = { x: 449.57977504626166, y: 562.0000000000007 }
    const head = headRect('main', anchor, -5)
    const [label] = placeLabels([
      { anchor, head, width: 67, height: 24 },
    ], { width: 958, height: 598 })
    expect(label.x).toBeGreaterThan(head.x + head.width)
  })
})
