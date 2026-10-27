import type { PinKind } from './pins.ts'
import type { ScreenPoint } from './rope.ts'
import { boundsFor } from './bounds.ts'
import { headOffset, PIN_SHAPES } from './pins.ts'

export interface Rect {
  x: number
  y: number
  width: number
  height: number
}

export interface Padding {
  top: number
  right: number
  bottom: number
  left: number
}

interface LatLng { lat: number, lng: number }

// Equirectangular, squashed by the cosine of the middle latitude so shapes look like the tiled map's
export function sketchProjection(points: readonly LatLng[], width: number, height: number, padding: Padding): (point: LatLng) => ScreenPoint {
  const bounds = boundsFor(points)
  const innerWidth = Math.max(0, width - padding.left - padding.right)
  const innerHeight = Math.max(0, height - padding.top - padding.bottom)
  const centreX = padding.left + innerWidth / 2
  const centreY = padding.top + innerHeight / 2
  if (!bounds)
    return () => ({ x: centreX, y: centreY })

  const [[west, south], [east, north]] = bounds
  const squash = Math.cos((south + north) / 2 * Math.PI / 180)
  const spanX = (east - west) * squash
  const spanY = north - south
  const scales = [
    spanX > 0
      ? innerWidth / spanX
      : Infinity,
    spanY > 0
      ? innerHeight / spanY
      : Infinity,
  ]
  const scale = Math.min(...scales)
  const middleLng = (west + east) / 2
  const middleLat = (south + north) / 2
  if (!Number.isFinite(scale))
    return () => ({ x: centreX, y: centreY })

  return ({ lat, lng }) => ({
    x: centreX + (lng - middleLng) * squash * scale,
    y: centreY - (lat - middleLat) * scale,
  })
}

export function headRect(kind: PinKind, anchor: ScreenPoint, tilt = 0): Rect {
  const { head } = PIN_SHAPES[kind]
  const offset = headOffset(kind, tilt)
  return {
    x: anchor.x + offset.x - head / 2,
    y: anchor.y + offset.y - head / 2,
    width: head,
    height: head,
  }
}

function overlap(a: Rect, b: Rect) {
  const width = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x)
  const height = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y)
  return width > 1e-6 && height > 1e-6
    ? width * height
    : 0
}

// Rounded, so float noise on a label that fits doesn't count against it
function outside(rect: Rect, box: { width: number, height: number }) {
  const area = rect.width * rect.height - overlap(rect, { x: 0, y: 0, ...box })
  return area > 0.01
    ? area
    : 0
}

export interface LabelRequest {
  anchor: ScreenPoint
  head: Rect
  width: number
  height: number
}

// Greedy: each label takes the first spot beside its pin that's clear of every head, earlier labels and the edges
export function placeLabels(requests: readonly LabelRequest[], box: { width: number, height: number }, obstacles: readonly Rect[] = [], gap = 5): Rect[] {
  const heads = requests.map(({ head }) => ({
    x: head.x - 2,
    y: head.y - 2,
    width: head.width + 4,
    height: head.height + 4,
  }))
  const needles = requests.map(({ anchor }) => ({
    x: anchor.x - 3,
    y: anchor.y - 3,
    width: 6,
    height: 6,
  }))
  const placed: Rect[] = []

  return requests.map(({ anchor, head, width, height }) => {
    const middleX = head.x + head.width / 2
    const middleY = head.y + head.height / 2
    const right = head.x + head.width + gap
    const left = head.x - gap - width
    const candidates: Rect[] = [
      { x: right, y: middleY - height / 2 },
      { x: left, y: middleY - height / 2 },
      { x: right, y: head.y - height + 4 },
      { x: left, y: head.y - height + 4 },
      { x: middleX - width / 2, y: head.y - gap - height },
      { x: anchor.x - width / 2, y: anchor.y + gap },
      { x: right, y: head.y + head.height - 4 },
      { x: left, y: head.y + head.height - 4 },
    ].map(spot => ({ ...spot, width, height }))

    let best = candidates[0]
    let bestScore = Infinity
    for (const candidate of candidates) {
      let score = outside(candidate, box) * 50
      for (const rect of heads)
        score += overlap(candidate, rect) * 100
      for (const rect of needles)
        score += overlap(candidate, rect) * 20
      for (const rect of obstacles)
        score += overlap(candidate, rect) * 20
      for (const rect of placed)
        score += overlap(candidate, rect) * 10
      if (score < bestScore) {
        best = candidate
        bestScore = score
      }
      if (score === 0)
        break
    }
    placed.push(best)
    return best
  })
}
