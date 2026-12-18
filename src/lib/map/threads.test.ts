import type { Rope } from './rope.ts'
import { describe, expect, it } from 'vitest'
import { createRope, restingShape } from './rope.ts'
import { buildThreads, dayTripSlots, dayTripTurns, drawThreads, exactStretch, STEP_DT, threadPhysics } from './threads.ts'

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

describe('buildThreads with legs', () => {
  const calgary = { lat: 51.04, lng: -114.07 }
  const frankfurt = { lat: 50.11, lng: 8.68 }
  const bremen = { lat: 53.08, lng: 8.8 }
  const butjadingen = {
    ...stop(1, 1, 53.56, 8.3),
    base: true,
  }
  const copenhagen = stop(2, 2, 55.68, 12.57)

  it('draws the legs into a stop in place of the straight line, in their own modes', () => {
    const threads = buildThreads([butjadingen, copenhagen], [], [], [
      {
        tripId: 1,
        segment: 'arrive',
        stopId: 2,
        from: { lat: 53.56, lng: 8.3 },
        to: { lat: 53.55, lng: 10 },
        mode: 'train',
      },
      {
        tripId: 1,
        segment: 'arrive',
        stopId: 2,
        from: { lat: 53.55, lng: 10 },
        to: { lat: 55.68, lng: 12.57 },
      },
    ])

    expect(threads.map(({ kind, to, mode }) => [kind, to.lng, mode])).toEqual([
      ['route', 10, 'train'],
      ['route', 12.57, undefined],
    ])
  })

  it('draws a road leg along its roads, and a flight with a stray path still as a string', () => {
    const roads = [
      { lat: 53.56, lng: 8.3 },
      { lat: 53.4, lng: 9.2 },
      { lat: 55.68, lng: 12.57 },
    ]
    const leg = {
      tripId: 1,
      segment: 'arrive' as const,
      stopId: 2,
      from: roads[0],
      to: roads[2],
      path: roads,
    }

    const [drive] = buildThreads([butjadingen, copenhagen], [], [], [
      { ...leg, mode: 'road' },
    ])
    expect(drive).toMatchObject({ exact: true, path: roads })

    const [flight] = buildThreads([butjadingen, copenhagen], [], [], [
      { ...leg, mode: 'flight' },
    ])
    expect(flight.path).toBeUndefined()
  })

  it('flies out along the legs, closes a real gap to the first stop and skips a short one from home', () => {
    const threads = buildThreads([butjadingen, copenhagen], [], [
      { tripId: 1, from: calgary, to: null },
    ], [
      {
        tripId: 1,
        segment: 'out',
        stopId: null,
        from: { lat: 51.1, lng: -114.0 },
        to: frankfurt,
        mode: 'flight',
      },
      {
        tripId: 1,
        segment: 'out',
        stopId: null,
        from: frankfurt,
        to: bremen,
        mode: 'flight',
      },
    ])

    // Calgary's airport is a few kilometres from home, so no connector there. Bremen to Butjadingen is about 60
    expect(threads.filter(thread => thread.kind === 'home').map(({ from, to, mode }) => [from.lat, to.lat, mode])).toEqual([
      [51.1, 50.11, 'flight'],
      [50.11, 53.08, 'flight'],
      [53.08, 53.56, undefined],
    ])
  })

  it('draws the way out and back it was given with no home, and nothing toward where they began', () => {
    const munich = { lat: 48.35, lng: 11.79 }
    const threads = buildThreads([butjadingen, copenhagen], [], [], [
      {
        tripId: 1,
        segment: 'out',
        stopId: null,
        from: frankfurt,
        to: bremen,
        mode: 'flight',
      },
      {
        tripId: 1,
        segment: 'back',
        stopId: null,
        from: { lat: 55.62, lng: 12.65 },
        to: munich,
        mode: 'flight',
      },
    ])
    const home = threads.filter(thread => thread.kind === 'home')

    // Bremen to Butjadingen closes the way out. Copenhagen's airport is a few kilometres from the stop, so no connector
    expect(home.map(({ from, to, step }) => [from.lat, to.lat, step])).toEqual([
      [50.11, 53.08, 0],
      [53.08, 53.56, 0],
      [55.62, 48.35, 2],
    ])
    expect(home.flatMap(({ from, to }) => [from, to]).some(point => point.lng < 0)).toBe(false)
  })

  it('falls back to the plain home leg for a trip without out legs', () => {
    const threads = buildThreads([butjadingen, copenhagen], [], [
      { tripId: 1, from: calgary, to: null },
    ], [])

    expect(threads.filter(thread => thread.kind === 'home')).toHaveLength(1)
  })

  it('makes a leg over the ground exact and leaves a flight, a gap and a plain line hanging', () => {
    const threads = buildThreads([
      butjadingen,
      { ...copenhagen, mode: 'train' as const },
      stop(3, 3, 59.33, 18.07),
    ], [], [
      { tripId: 1, from: calgary, to: null },
    ], [
      {
        tripId: 1,
        segment: 'out',
        stopId: null,
        from: { lat: 51.1, lng: -114.0 },
        to: frankfurt,
        mode: 'flight',
      },
      {
        tripId: 1,
        segment: 'out',
        stopId: null,
        from: frankfurt,
        to: bremen,
        mode: 'train',
      },
      {
        tripId: 1,
        segment: 'arrive',
        stopId: 2,
        from: { lat: 53.56, lng: 8.3 },
        to: { lat: 53.55, lng: 10 },
      },
      {
        tripId: 1,
        segment: 'arrive',
        stopId: 2,
        from: { lat: 53.55, lng: 10 },
        to: { lat: 55.68, lng: 12.57 },
        mode: 'ship',
      },
    ])

    // The second arrive leg has no mode of its own and takes the stop's train. Bremen to Butjadingen is the gap closer,
    // and Copenhagen to Stockholm has no legs at all
    expect(threads.map(({ kind, to, exact }) => [kind, to.lat, exact ?? false])).toEqual([
      ['route', 53.55, true],
      ['route', 55.68, true],
      ['route', 59.33, false],
      ['home', 50.11, false],
      ['home', 53.08, true],
      ['home', 53.56, false],
    ])
  })
})

describe('exactStretch', () => {
  it('holds only for a stretch with legs that all went over the ground', () => {
    expect(exactStretch([
      { mode: 'train' },
      { mode: 'road' },
      { mode: 'ship' },
    ])).toBe(true)
    expect(exactStretch([
      { mode: 'train' },
      {},
    ], 'train')).toBe(true)
    expect(exactStretch([
      { mode: 'train' },
      { mode: 'flight' },
    ])).toBe(false)
    expect(exactStretch([
      { mode: 'train' },
      {},
    ])).toBe(false)
    expect(exactStretch([], 'train')).toBe(false)
  })
})

describe('buildThreads', () => {
  it('gives a leg the way I arrived at its far end', () => {
    const threads = buildThreads([
      {
        ...stop(1, 1, 50, 20),
        mode: 'flight' as const,
      },
      {
        ...stop(2, 2, 52, 21),
        mode: 'train' as const,
      },
    ], [])

    expect(threads.map(thread => thread.mode)).toEqual(['train'])
  })

  it('ties home to the first stop and the last stop back home', () => {
    const threads = buildThreads([
      {
        ...stop(1, 1, 50, 20),
        mode: 'flight' as const,
      },
      stop(2, 2, 52, 21),
    ], [], [
      {
        tripId: 1,
        from: { lat: 51, lng: -114 },
        to: { lat: 53.5, lng: 8.3 },
        mode: 'train',
      },
    ])

    expect(threads.filter(thread => thread.kind === 'home')).toEqual([
      {
        kind: 'home',
        tripId: 1,
        from: { lat: 51, lng: -114 },
        to: { lat: 50, lng: 20 },
        mode: 'flight',
        step: 0,
      },
      {
        kind: 'home',
        tripId: 1,
        from: { lat: 52, lng: 21 },
        to: { lat: 53.5, lng: 8.3 },
        mode: 'train',
        step: 2,
      },
    ])
  })

  it('draws no home leg for a trip with no home on file, or one that isn\'t over', () => {
    const threads = buildThreads([
      stop(1, 1, 50, 20),
      stop(2, 2, 52, 21),
      stop(3, 1, 10, 10, 2),
    ], [], [
      { tripId: 1, from: null, to: null },
      {
        tripId: 9,
        from: { lat: 1, lng: 1 },
        to: null,
      },
    ])

    expect(threads.every(thread => thread.kind === 'route')).toBe(true)
  })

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
        step: 1,
      },
      {
        kind: 'route',
        tripId: 1,
        from: { lat: 40, lng: -8 },
        to: { lat: 39, lng: -9 },
        step: 2,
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
    const turn = { tripId: 1, step: 0, slot: 0, loop: 0 }
    expect(threads).toEqual([
      {
        kind: 'daytrip',
        ...turn,
        from: { lat: 38.7, lng: -9.1 },
        to: { lat: 38.8, lng: -9.4 },
      },
      {
        kind: 'daytrip',
        ...turn,
        from: { lat: 38.8, lng: -9.4 },
        to: { lat: 38.78, lng: -9.5 },
      },
      {
        kind: 'daytrip',
        ...turn,
        from: { lat: 38.78, lng: -9.5 },
        to: { lat: 38.7, lng: -9.1 },
      },
    ])
  })

  it('wears the trip\'s ink and rests on its base\'s step', () => {
    const threads = buildThreads([
      {
        ...stop(1, 1, 50.06, 19.94),
        color: '#3f6b4a',
      },
      {
        ...stop(2, 1, 52.23, 21.01),
        color: '#3f6b4a',
      },
    ], [
      {
        stopId: 2,
        pins: [
          { lat: 52.34, lng: 14.55, label: '2a' },
        ],
      },
    ])

    expect(threads.filter(thread => thread.kind === 'daytrip')).toMatchObject([
      { color: '#3f6b4a', step: 1 },
      { color: '#3f6b4a', step: 1 },
    ])
  })

  it('draws a routed day trip as one loop along its path, in its mode', () => {
    const threads = buildThreads([
      stop(1, 1, 49.24, -124.8),
    ], [
      {
        stopId: 1,
        mode: 'road',
        pins: [
          { lat: 49.15, lng: -125.9, label: '1a' },
        ],
        path: [
          [-124.8, 49.24],
          [-125.3, 49.2],
          [-125.9, 49.15],
          [-124.8, 49.24],
        ],
      },
    ])

    expect(threads).toEqual([
      {
        kind: 'daytrip',
        tripId: 1,
        step: 0,
        slot: 0,
        loop: 0,
        mode: 'road',
        exact: true,
        from: { lat: 49.24, lng: -124.8 },
        to: { lat: 49.24, lng: -124.8 },
        path: [
          { lat: 49.24, lng: -124.8 },
          { lat: 49.2, lng: -125.3 },
          { lat: 49.15, lng: -125.9 },
          { lat: 49.24, lng: -124.8 },
        ],
      },
    ])
  })

  it('lays a train day trip straight between its stations', () => {
    const threads = buildThreads([
      stop(1, 1, 52.23, 21.01),
    ], [
      {
        stopId: 1,
        mode: 'train',
        pins: [
          { lat: 52.34, lng: 14.55, label: '1a' },
        ],
      },
    ])

    expect(threads).toMatchObject([
      { kind: 'daytrip', mode: 'train', exact: true },
      { kind: 'daytrip', mode: 'train', exact: true },
    ])
  })

  it('draws a day trip\'s steps in place of its loop, each by its own mode or the day trip\'s, wherever they start', () => {
    const dayTrip = {
      id: 7,
      stopId: 1,
      mode: 'road' as const,
      pins: [
        { lat: 49.15, lng: -125.9, label: '1a' },
      ],
    }
    const step = (from: [number, number], to: [number, number], mode?: 'ship') => ({
      tripId: 1,
      segment: 'day' as const,
      stopId: null,
      dayTripId: 7,
      from: { lat: from[0], lng: from[1] },
      to: { lat: to[0], lng: to[1] },
      ...mode
        ? { mode }
        : {},
    })

    const threads = buildThreads([
      stop(1, 1, 49.24, -124.8),
    ], [dayTrip], [], [
      step([49.3, -124.9], [49.15, -125.9]),
      step([49.15, -125.9], [49.1, -126.2], 'ship'),
      {
        ...step([1, 1], [2, 2]),
        dayTripId: 8,
      },
    ])

    expect(threads).toEqual([
      {
        kind: 'daytrip',
        tripId: 1,
        step: 0,
        slot: 0,
        loop: 0,
        mode: 'road',
        exact: true,
        from: { lat: 49.3, lng: -124.9 },
        to: { lat: 49.15, lng: -125.9 },
      },
      {
        kind: 'daytrip',
        tripId: 1,
        step: 0,
        slot: 0,
        loop: 0,
        mode: 'ship',
        exact: true,
        from: { lat: 49.15, lng: -125.9 },
        to: { lat: 49.1, lng: -126.2 },
      },
    ])

    // Without an id it can't be matched to steps, so it keeps its loop
    expect(buildThreads([
      stop(1, 1, 49.24, -124.8),
    ], [
      { ...dayTrip, id: undefined },
    ], [], [
      step([49.3, -124.9], [49.15, -125.9]),
    ]).map(thread => thread.from)).toEqual([
      { lat: 49.24, lng: -124.8 },
      { lat: 49.15, lng: -125.9 },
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
        slot: 0,
        loop: 0,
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

describe('dayTripSlots', () => {
  it('takes the day trips from a base in date order, sharing a turn on the same day', () => {
    expect(dayTripSlots([
      { stopId: 1, date: '2025-09-12' },
      { stopId: 1, date: '2025-09-11' },
      { stopId: 1, date: '2025-09-12' },
      { stopId: 2, date: '2025-09-14' },
      { stopId: 1 },
    ])).toEqual([1, 0, 1, 0, 2])
  })

  it('counts the turns at each base', () => {
    expect(dayTripTurns([
      { stopId: 1, date: '2025-09-11' },
      { stopId: 1, date: '2025-09-12' },
      { stopId: 2 },
    ])).toEqual(new Map([
      [1, 2],
      [2, 1],
    ]))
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
    const strokes: { style: string, width: number, alpha: number, dash?: number[] }[] = []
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
      dash: [] as number[],
      setLineDash(dash: number[]) {
        this.dash = dash
      },
      stroke() {
        strokes.push({
          style: this.strokeStyle,
          width: this.lineWidth,
          alpha: this.globalAlpha,
          ...this.dash.length
            ? { dash: this.dash }
            : {},
        })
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

  const palette = {
    route: 'red',
    shadow: 'ink',
    daytrip: 'sepia',
    paper: 'paper',
  }
  const rope = (): Rope => createRope({ x: 0, y: 0 }, { x: 100, y: 0 })

  it('dashes home legs under the routes and stops dashing after them', () => {
    const { ctx, strokes } = recorder()
    drawThreads(ctx as unknown as CanvasRenderingContext2D, [
      {
        kind: 'route',
        rope: rope(),
      },
      {
        kind: 'home',
        rope: rope(),
        color: 'teal',
      },
    ], palette, 1)

    expect(strokes[0]).toEqual({
      style: 'teal',
      width: 1.4,
      alpha: 0.6,
      dash: [5, 5],
    })
    expect(strokes.slice(1).every(stroke => !stroke.dash)).toBe(true)
  })

  it('lays sleepers over a train and hollows a road with paper', () => {
    const train = recorder()
    drawThreads(train.ctx as unknown as CanvasRenderingContext2D, [
      {
        kind: 'route',
        rope: rope(),
        mode: 'train',
      },
    ], palette, 1)
    expect(train.strokes.slice(1)).toEqual([
      { style: 'red', width: 2, alpha: 1 },
      { style: 'red', width: 1, alpha: 1 },
    ])

    const road = recorder()
    drawThreads(road.ctx as unknown as CanvasRenderingContext2D, [
      {
        kind: 'route',
        rope: rope(),
        mode: 'road',
      },
    ], palette, 1)
    expect(road.strokes.slice(1)).toEqual([
      { style: 'red', width: 3.6, alpha: 1 },
      { style: 'paper', width: 1.1, alpha: 1 },
    ])
  })

  it('dots a flight and its shadow, and stops dotting after it', () => {
    const { ctx, strokes } = recorder()
    drawThreads(ctx as unknown as CanvasRenderingContext2D, [
      {
        kind: 'route',
        rope: rope(),
        mode: 'flight',
      },
      {
        kind: 'route',
        rope: rope(),
      },
    ], palette, 1)

    expect(strokes).toEqual([
      {
        style: 'ink',
        width: 2,
        alpha: 0.2,
        dash: [0.1, 6],
      },
      {
        style: 'red',
        width: 2,
        alpha: 1,
        dash: [0.1, 6],
      },
      { style: 'ink', width: 2, alpha: 0.2 },
      { style: 'red', width: 2, alpha: 1 },
    ])
  })

  it('draws a ship as one wavy stroke', () => {
    const { ctx, strokes } = recorder()
    drawThreads(ctx as unknown as CanvasRenderingContext2D, [
      {
        kind: 'route',
        rope: rope(),
        mode: 'ship',
      },
    ], palette, 1)

    expect(strokes.slice(1)).toEqual([
      { style: 'red', width: 2, alpha: 1 },
    ])
  })
})

describe('drawThreads zoomed in close', () => {
  // A 400 by 300 canvas, counting every path command
  function counter() {
    const calls = {
      moveTo: 0,
      lineTo: 0,
      quadraticCurveTo: 0,
      stroke: 0,
    }
    const offsets: number[] = []
    const ctx = {
      canvas: { width: 400, height: 300 },
      strokeStyle: '',
      lineWidth: 1,
      globalAlpha: 1,
      lineDashOffset: 0,
      save() {},
      restore() {},
      setTransform() {},
      clearRect() {},
      beginPath() {},
      setLineDash() {},
      moveTo() {
        calls.moveTo++
      },
      lineTo() {
        calls.lineTo++
      },
      quadraticCurveTo() {
        calls.quadraticCurveTo++
      },
      stroke() {
        calls.stroke++
        offsets.push(this.lineDashOffset)
      },
    }
    return { ctx: ctx as unknown as CanvasRenderingContext2D, calls, offsets }
  }

  const palette = {
    route: 'red',
    shadow: 'ink',
    daytrip: 'sepia',
    paper: 'paper',
  }
  // A leg a million pixels long that crosses the canvas
  const long = (): Rope => createRope({ x: -500000, y: 150 }, { x: 500000, y: 150 })

  it('lays only the sleepers that land on the canvas', () => {
    const { ctx, calls } = counter()
    drawThreads(ctx, [
      {
        kind: 'route',
        rope: long(),
        mode: 'train',
      },
    ], palette, 1)

    // About 460 pixels of line across the canvas and its margin, a sleeper every 7
    expect(calls.lineTo).toBeGreaterThan(50)
    expect(calls.lineTo).toBeLessThan(120)
  })

  it('keeps a ship\'s wave to the canvas', () => {
    const { ctx, calls } = counter()
    drawThreads(ctx, [
      {
        kind: 'route',
        rope: long(),
        mode: 'ship',
      },
    ], palette, 1)
    expect(calls.quadraticCurveTo).toBeLessThan(400)
  })

  it('dashes only the stretch on the canvas, in step with the whole leg', () => {
    const { ctx, calls, offsets } = counter()
    drawThreads(ctx, [
      {
        kind: 'home',
        rope: long(),
      },
    ], palette, 1)

    expect(calls.stroke).toBe(1)
    expect(calls.quadraticCurveTo).toBeLessThan(10)
    // The run starts a little left of the canvas, nearly half a million pixels along the leg
    expect(offsets[0]).toBeGreaterThan(498000)
    expect(offsets[0]).toBeLessThan(500100)
  })

  it('draws nothing of a thread that misses the canvas', () => {
    const { ctx, calls } = counter()
    const away = createRope({ x: -500000, y: 9000 }, { x: 500000, y: 9000 })
    drawThreads(ctx, [
      { kind: 'route', rope: away, mode: 'train' },
      { kind: 'daytrip', rope: away },
    ], palette, 1)
    expect(calls.moveTo + calls.lineTo + calls.quadraticCurveTo).toBe(0)
  })

  it('draws a thread that fits the canvas as one whole subpath', () => {
    const { ctx, calls } = counter()
    drawThreads(ctx, [
      {
        kind: 'daytrip',
        rope: createRope({ x: 10, y: 10 }, { x: 300, y: 200 }),
      },
    ], palette, 1)
    // Thirteen curves through the midpoints and the straight end
    expect(calls.moveTo).toBe(1)
    expect(calls.quadraticCurveTo).toBe(14)
  })
})
