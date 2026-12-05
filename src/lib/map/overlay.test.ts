import type { ScreenPoint } from './rope.ts'
import type { Thread } from './threads.ts'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { threadOverlay } from './overlay.ts'

// Every stroke with the points of the path it drew, keyed by the colour it was drawn in
function recorder() {
  const strokes: { style: string, points: ScreenPoint[] }[] = []
  let path: ScreenPoint[] = []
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
    setLineDash() {},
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

describe('tracing a picked trip', () => {
  // Given out of order: the second stretch of the way first
  const threads: Thread[] = [
    {
      kind: 'route',
      from: { lat: 0, lng: 100 },
      to: { lat: 0, lng: 200 },
      tripId: 2,
      color: 'second',
      mode: 'road',
      exact: true,
    },
    {
      kind: 'route',
      from: { lat: 0, lng: 0 },
      to: { lat: 0, lng: 100 },
      tripId: 2,
      color: 'first',
      mode: 'road',
      exact: true,
    },
  ]

  it('draws the way out from its start, a stretch at a time', () => {
    const now = vi.spyOn(performance, 'now').mockReturnValue(0)
    const overlay = threadOverlay({
      target: { clientWidth: 300, clientHeight: 100 } as HTMLElement,
      insert() {},
      threads,
      project: ({ lat, lng }) => ({ x: lng, y: lat }),
      palette: { route: 'red', shadow: 'shadow', daytrip: 'sepia' },
      reducedMotion: false,
    })
    const strokes = (style: string) => recorded.strokes.filter(stroke => stroke.style === style)

    overlay.trace(2)
    // A fifth of the way in time, eased to just under half the length: most of the first stretch and none of the second
    now.mockReturnValue(320)
    recorded.strokes.length = 0
    overlay.move()

    expect(strokes('second')).toEqual([])
    const first = strokes('first').at(-1)!.points
    expect(first[0]).toEqual({ x: 0, y: 0 })
    expect(first.at(-1)!.x).toBeCloseTo(97.6, 1)

    // Done drawing, both stretches are whole again
    now.mockReturnValue(2000)
    overlay.move()
    expect(strokes('second').at(-1)!.points.at(-1)).toEqual({ x: 200, y: 0 })
    now.mockRestore()
  })
})
