import type { Rope } from './rope.ts'
import { describe, expect, it } from 'vitest'
import { createRope, restingShape } from './rope.ts'
import { buildThreads, drawThreads, STEP_DT, threadPhysics } from './threads.ts'

function stop(id: number, position: number, lat: number, lng: number, tripId = 1) {
  return {
    id,
    tripId,
    name: `Stop ${id}`,
    lat,
    lng,
    position,
  }
}

describe('buildThreads', () => {
  it('ties consecutive stops of each trip, in position order', () => {
    const threads = buildThreads([
      stop(2, 2, 40, -8),
      stop(1, 1, 41, -8),
      stop(3, 3, 39, -9),
      stop(4, 1, 50, 10, 2),
    ], [])
    expect(threads).toEqual([
      {
        kind: 'route',
        tripId: 1,
        from: { lat: 41, lng: -8 },
        to: { lat: 40, lng: -8 },
      },
      {
        kind: 'route',
        tripId: 1,
        from: { lat: 40, lng: -8 },
        to: { lat: 39, lng: -9 },
      },
    ])
  })

  it('hands a route its trip\'s ink', () => {
    const threads = buildThreads([
      {
        ...stop(1, 1, 41, -8),
        color: '#3f6b4a',
      },
      {
        ...stop(2, 2, 40, -8),
        color: '#3f6b4a',
      },
    ], [])

    expect(threads).toMatchObject([
      { kind: 'route', tripId: 1, color: '#3f6b4a' },
    ])
  })

  it('loops a day trip from its base through the pins and back', () => {
    const threads = buildThreads([
      stop(1, 1, 38.7, -9.1),
    ], [
      {
        stopId: 1,
        pins: [
          { lat: 38.8, lng: -9.4, label: '1a' },
          { lat: 38.78, lng: -9.5, label: '1b' },
        ],
      },
    ])
    expect(threads).toEqual([
      {
        kind: 'daytrip',
        tripId: 1,
        from: { lat: 38.7, lng: -9.1 },
        to: { lat: 38.8, lng: -9.4 },
      },
      {
        kind: 'daytrip',
        tripId: 1,
        from: { lat: 38.8, lng: -9.4 },
        to: { lat: 38.78, lng: -9.5 },
      },
      {
        kind: 'daytrip',
        tripId: 1,
        from: { lat: 38.78, lng: -9.5 },
        to: { lat: 38.7, lng: -9.1 },
      },
    ])
  })

  it('strings only the pins together when the base isn\'t on the map', () => {
    const threads = buildThreads([], [
      {
        stopId: 9,
        pins: [
          { lat: 1, lng: 1, label: '1a' },
          { lat: 2, lng: 2, label: '1b' },
        ],
      },
    ])
    expect(threads).toEqual([
      {
        kind: 'daytrip',
        from: { lat: 1, lng: 1 },
        to: { lat: 2, lng: 2 },
      },
    ])
  })

  it('skips legs between two pins on the same spot', () => {
    expect(buildThreads([
      stop(1, 1, 40, -8),
      stop(2, 2, 40, -8),
    ], [])).toEqual([])
  })
})

describe('threadPhysics', () => {
  const sag = (chord: number) => {
    const physics = threadPhysics(chord)
    const rope = createRope({ x: 0, y: 0 }, { x: chord, y: 0 }, { slack: physics.slack })
    restingShape(rope, 20000, {
      gravity: physics.gravity,
      damping: 0.9,
      dt: STEP_DT,
      epsilon: physics.epsilon,
    })
    return rope.points[7].y
  }

  it('rests at 4% to 6% of the chord at any zoom', () => {
    for (const chord of [40, 150, 450]) {
      expect(sag(chord) / chord).toBeGreaterThan(0.04)
      expect(sag(chord) / chord).toBeLessThan(0.06)
    }
  })

  it('sags proportionally less across a long chord', () => {
    expect(sag(3000) / 3000).toBeLessThan(sag(300) / 300 * 0.7)
    expect(sag(3000)).toBeLessThan(100)
  })
})

describe('drawThreads', () => {
  function recorder() {
    const strokes: { style: string, width: number, alpha: number }[] = []
    const ctx = {
      canvas: { width: 200, height: 100 },
      strokeStyle: '',
      lineWidth: 1,
      globalAlpha: 1,
      lineCap: 'butt',
      lineJoin: 'miter',
      cleared: false,
      save() {},
      restore() {},
      setTransform() {},
      clearRect() {
        this.cleared = true
      },
      beginPath() {},
      moveTo() {},
      lineTo() {},
      quadraticCurveTo() {},
      stroke() {
        strokes.push({ style: this.strokeStyle, width: this.lineWidth, alpha: this.globalAlpha })
      },
    }
    return { ctx, strokes }
  }

  it('clears, then draws day trips under the routes and each route over its shadow', () => {
    const { ctx, strokes } = recorder()
    const rope = (): Rope => createRope({ x: 0, y: 0 }, { x: 100, y: 0 })
    drawThreads(ctx as unknown as CanvasRenderingContext2D, [
      {
        kind: 'route',
        rope: rope(),
      },
      {
        kind: 'daytrip',
        rope: rope(),
      },
    ], { route: 'red', shadow: 'ink', daytrip: 'sepia' }, 2)
    expect(ctx.cleared).toBe(true)
    expect(strokes).toEqual([
      { style: 'sepia', width: 1.2, alpha: 0.75 },
      { style: 'ink', width: 2, alpha: 0.2 },
      { style: 'red', width: 2, alpha: 1 },
    ])
  })
})
