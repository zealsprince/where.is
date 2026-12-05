import type { ScreenPoint } from './rope.ts'
import type { Thread } from './threads.ts'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { threadOverlay } from './overlay.ts'

// Every stroke with the points of the path it drew, keyed by the colour it was drawn in
function recorder() {
  const strokes: { style: string, points: ScreenPoint[], dashed: boolean, alpha: number }[] = []
  let path: ScreenPoint[] = []
  let dash: number[] = []
  const ctx = {
    canvas: { width: 200, height: 100 },
    strokeStyle: '',
    lineWidth: 1,
    globalAlpha: 1,
    lineCap: 'butt',
    lineJoin: 'miter',
    lineDashOffset: 0,
    save() {},
    restore() {},
    setTransform() {},
    clearRect() {},
    setLineDash(next: number[]) {
      dash = next
    },
    beginPath() {
      path = []
    },
    moveTo(x: number, y: number) {
      path.push({ x, y })
    },
    lineTo(x: number, y: number) {
      path.push({ x, y })
    },
    quadraticCurveTo(cx: number, cy: number, x: number, y: number) {
      path.push({ x: cx, y: cy }, { x, y })
    },
    fillStyle: '',
    arc() {},
    fill() {},
    stroke() {
      strokes.push({
        style: ctx.strokeStyle,
        points: [...path],
        dashed: dash.length > 0,
        alpha: ctx.globalAlpha,
      })
    },
  }
  return { ctx, strokes }
}

let recorded: ReturnType<typeof recorder>

beforeEach(() => {
  recorded = recorder()
  const canvas = {
    width: 0,
    height: 0,
    style: {},
    setAttribute() {},
    getContext: () => recorded.ctx,
    remove() {},
  }
  vi.stubGlobal('document', {
    createElement: () => canvas,
  })
  vi.stubGlobal('window', { devicePixelRatio: 1 })
  vi.stubGlobal('ResizeObserver', class {
    observe() {}
    disconnect() {}
  })
  // Frames never run, so whatever is drawn is what the overlay drew straight away
  vi.stubGlobal('requestAnimationFrame', () => 1)
  vi.stubGlobal('cancelAnimationFrame', () => {})
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('threadOverlay', () => {
  const across = {
    from: { lat: 0, lng: 0 },
    to: { lat: 0, lng: 100 },
  }
  const threads: Thread[] = [
    {
      kind: 'route',
      ...across,
      tripId: 1,
      color: 'exact',
      mode: 'road',
      exact: true,
    },
    {
      kind: 'route',
      ...across,
      tripId: 1,
      color: 'flight',
      mode: 'flight',
    },
  ]

  // The pins sit wherever shift says at the moment the overlay asks
  function open(reducedMotion: boolean, shift = { x: 0, y: 0 }) {
    return threadOverlay({
      target: { clientWidth: 200, clientHeight: 100 } as HTMLElement,
      insert() {},
      threads,
      project: ({ lat, lng }) => ({ x: lng + shift.x, y: lat + shift.y }),
      palette: { route: 'red', shadow: 'shadow', daytrip: 'sepia' },
      reducedMotion,
    })
  }

  const drawn = (style: string) => recorded.strokes.filter(stroke => stroke.style === style).at(-1)!.points

  it('lays an exact leg straight between its ends and lets a flight sag', () => {
    open(false)

    expect(drawn('exact').every(point => point.y === 0)).toBe(true)
    expect(drawn('exact').at(-1)).toEqual({ x: 100, y: 0 })
    expect(Math.max(...drawn('flight').map(point => point.y))).toBeGreaterThan(1)
  })

  it('keeps an exact leg straight when its trip fades and when the map moves', () => {
    const shift = { x: 0, y: 0 }
    const overlay = open(false, shift)

    overlay.emphasize(new Map([
      [1, 0.4],
    ]))
    expect(drawn('exact').every(point => point.y === 0)).toBe(true)
    expect(Math.max(...drawn('flight').map(point => point.y))).toBeGreaterThan(1)

    shift.x = 30
    shift.y = 20
    overlay.move()
    expect(drawn('exact')[0]).toEqual({ x: 30, y: 20 })
    expect(drawn('exact').every(point => point.y === 20)).toBe(true)
  })

  it('stays straight when settled, the way the timeline draws it', () => {
    open(true)

    expect(drawn('exact').every(point => point.y === 0)).toBe(true)
    expect(Math.max(...drawn('flight').map(point => point.y))).toBeGreaterThan(1)
  })
})

describe('the way out and back', () => {
  const threads: Thread[] = [
    {
      kind: 'home',
      from: { lat: 0, lng: 0 },
      to: { lat: 0, lng: 100 },
      tripId: 3,
      color: 'drive',
      mode: 'road',
      exact: true,
    },
    {
      kind: 'home',
      from: { lat: 0, lng: 100 },
      to: { lat: 0, lng: 200 },
      tripId: 3,
      color: 'fly',
      mode: 'flight',
    },
  ]

  it('draws a drive like any other leg and leaves a flight dashed', () => {
    const overlay = threadOverlay({
      target: { clientWidth: 300, clientHeight: 100 } as HTMLElement,
      insert() {},
      threads,
      project: ({ lat, lng }) => ({ x: lng, y: lat }),
      palette: { route: 'red', shadow: 'shadow', daytrip: 'sepia' },
      reducedMotion: true,
    })
    overlay.showHomes(3)
    const strokes = (style: string) => recorded.strokes.filter(stroke => stroke.style === style)

    expect(strokes('drive').length).toBeGreaterThan(0)
    expect(strokes('drive').some(stroke => stroke.dashed)).toBe(false)
    expect(strokes('fly').every(stroke => stroke.dashed)).toBe(true)
  })
})

describe('playing a picked trip out', () => {
  // Given out of order: the way into the second stop first
  const threads: Thread[] = [
    {
      kind: 'route',
      from: { lat: 0, lng: 100 },
      to: { lat: 0, lng: 200 },
      tripId: 2,
      color: 'second',
      mode: 'road',
      exact: true,
      step: 2,
    },
    {
      kind: 'route',
      from: { lat: 0, lng: 0 },
      to: { lat: 0, lng: 100 },
      tripId: 2,
      color: 'first',
      mode: 'road',
      exact: true,
      step: 1,
    },
  ]
  // No way out to draw, so it starts resting at the first stop
  const steps = [
    { travel: 1000, dwell: 500, stop: 10 },
    { travel: 1000, dwell: 500, stop: 11 },
    { travel: 1000, dwell: 500, stop: 12 },
    { travel: 1000, dwell: 0, stop: null },
  ]

  it('draws the way into each stop in turn, rests there, and says where it is', () => {
    const now = vi.spyOn(performance, 'now').mockReturnValue(0)
    const overlay = threadOverlay({
      target: { clientWidth: 300, clientHeight: 100 } as HTMLElement,
      insert() {},
      threads,
      project: ({ lat, lng }) => ({ x: lng, y: lat }),
      palette: { route: 'red', shadow: 'shadow', daytrip: 'sepia' },
      reducedMotion: false,
    })
    // Drawn in full, and the faded whole that stays underneath while it plays
    const last = (style: string) => recorded.strokes.filter(stroke => stroke.style === style && stroke.alpha === 1).at(-1)
    const faded = (style: string) => recorded.strokes.filter(stroke => stroke.style === style && stroke.alpha < 1)
    const passed: (number | null)[] = []
    const at = (time: number) => {
      now.mockReturnValue(time)
      recorded.strokes.length = 0
      overlay.move()
    }

    overlay.trace(2, steps, step => passed.push(step))

    // Halfway along the way into the second stop, after resting half a second at the first
    at(1000)
    expect(last('first')!.points.at(-1)!.x).toBeCloseTo(50)
    expect(last('second')).toBeUndefined()
    expect(faded('second').at(-1)!.points.at(-1)).toEqual({ x: 200, y: 0 })

    // Halfway into the third
    at(2500)
    expect(last('first')!.points.at(-1)).toEqual({ x: 100, y: 0 })
    expect(last('second')!.points.at(-1)!.x).toBeCloseTo(150)

    // Played out, everything whole again
    at(5000)
    expect(last('second')!.points.at(-1)).toEqual({ x: 200, y: 0 })
    expect(passed).toEqual([1, 2, null])
    now.mockRestore()
  })
})
