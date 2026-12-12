import type { PinTarget } from './pins.ts'
import type { ScreenPoint } from './rope.ts'

// A place someone has been, drawn as a plain dot in their colour. One traveller's dots that crowd together on screen
// become one dot with a count, and the dots of different travellers never merge
export interface Place {
  lat: number
  lng: number
  // How many places this one stands for: more than one when the server merged a crowded corner already
  count: number
  // Whose it is. Dots only merge within a group
  group: number
  // The group's name, for the title of a merged dot
  who: string
  color: string
  // Drawn as a ring, for a group that shares its colour with another
  hollow?: boolean
  title: string
  target: PinTarget
}

export interface Cluster<T> {
  group: number
  members: T[]
  // The places it stands for, the members' own counts added up
  count: number
  // On screen, the members' middle weighted by their counts
  x: number
  y: number
}

// Dots closer than this many pixels to the first of a cluster join it
export const MERGE_RADIUS = 30

// The room one dot takes when dots of different groups are laid side by side
export const DOT_ROOM = 22

// One group's places at a time, each joining the first cluster of its group within radius or starting its own. A grid
// of radius-sized cells means each place only looks at the clusters in the cells around it
export function clusterPlaces<T extends { group: number, count: number }>(places: readonly T[], at: (place: T) => ScreenPoint, radius = MERGE_RADIUS): Cluster<T>[] {
  interface Growing { group: number, members: T[], count: number, seed: ScreenPoint, sumX: number, sumY: number }
  const clusters: Growing[] = []
  const cells = new Map<string, Growing[]>()
  const cellOf = (x: number, y: number) => `${Math.floor(x / radius)}:${Math.floor(y / radius)}`

  for (const place of places) {
    const point = at(place)
    const column = Math.floor(point.x / radius)
    const row = Math.floor(point.y / radius)

    let near: Growing | undefined
    for (let dx = -1; dx <= 1 && !near; dx++) {
      for (let dy = -1; dy <= 1 && !near; dy++) {
        near = cells.get(`${column + dx}:${row + dy}`)?.find(cluster => cluster.group === place.group
          && Math.hypot(cluster.seed.x - point.x, cluster.seed.y - point.y) <= radius)
      }
    }

    if (near) {
      near.members.push(place)
      near.count += place.count
      near.sumX += point.x * place.count
      near.sumY += point.y * place.count
      continue
    }

    const fresh = {
      group: place.group,
      members: [place],
      count: place.count,
      seed: point,
      sumX: point.x * place.count,
      sumY: point.y * place.count,
    }
    clusters.push(fresh)
    const key = cellOf(point.x, point.y)
    cells.set(key, [
      ...cells.get(key) ?? [],
      fresh,
    ])
  }

  return clusters.map(({ group, members, count, seed, sumX, sumY }) => ({
    group,
    members,
    count,
    // A lone place sits exactly where it is
    x: members.length === 1
      ? seed.x
      : sumX / count,
    y: members.length === 1
      ? seed.y
      : sumY / count,
  }))
}

// How far to move each dot so dots of different groups that would sit on each other stand in a row instead, centred on
// where they were. Dots of one group never need it, they'd have merged
export function spread(dots: readonly { group: number, x: number, y: number }[], room = DOT_ROOM): ScreenPoint[] {
  const parent = dots.map((_, index) => index)
  const root = (index: number): number => parent[index] === index
    ? index
    : parent[index] = root(parent[index])

  for (let a = 0; a < dots.length; a++) {
    for (let b = a + 1; b < dots.length; b++) {
      if (dots[a].group !== dots[b].group && Math.hypot(dots[a].x - dots[b].x, dots[a].y - dots[b].y) < room)
        parent[root(b)] = root(a)
    }
  }

  const offsets = dots.map(() => ({ x: 0, y: 0 }))
  const bunches = new Map<number, number[]>()
  for (const index of dots.keys()) {
    bunches.set(root(index), [
      ...bunches.get(root(index)) ?? [],
      index,
    ])
  }

  for (const bunch of bunches.values()) {
    if (bunch.length < 2)
      continue

    const middle = {
      x: bunch.reduce((sum, index) => sum + dots[index].x, 0) / bunch.length,
      y: bunch.reduce((sum, index) => sum + dots[index].y, 0) / bunch.length,
    }
    const row = bunch.toSorted((a, b) => dots[a].group - dots[b].group || dots[a].x - dots[b].x)
    for (const [at, index] of row.entries()) {
      offsets[index] = {
        x: middle.x + (at - (row.length - 1) / 2) * room - dots[index].x,
        y: middle.y - dots[index].y,
      }
    }
  }

  return offsets
}

// How wide a dot is drawn: a lone place small, a cluster growing a little with what it holds
export function dotSize(count: number) {
  return count === 1
    ? 12
    : Math.min(30, 18 + Math.round(Math.log2(count) * 2))
}
