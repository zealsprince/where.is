import { km } from '../geo.ts'

interface Point { lat: number, lng: number }

interface Traced {
  kind?: string
  exact?: boolean
  mode?: string
  path?: readonly Point[]
}

// Where a path is at each of these shares of its length. Two paths that agree at all of them, one way round or
// the other, run along the same line
const SAMPLES = [
  0,
  0.125,
  0.25,
  0.375,
  0.5,
  0.625,
  0.75,
  0.875,
  1,
]
// Close enough that the two lines would sit in the same stroke at any zoom the site shows a whole trip at
const SAME_KM = 0.5

function samples(path: readonly Point[]) {
  const lengths = [0]
  for (let index = 1; index < path.length; index++)
    lengths.push(lengths[index - 1] + km(path[index - 1], path[index]))
  const total = lengths.at(-1)!

  return SAMPLES.map((share) => {
    const at = share * total
    const index = Math.max(1, lengths.findIndex(length => length >= at))
    const [a, b] = [path[index - 1], path[index]]
    const span = lengths[index] - lengths[index - 1]
    const t = span > 0
      ? (at - lengths[index - 1]) / span
      : 0
    return { lat: a.lat + (b.lat - a.lat) * t, lng: a.lng + (b.lng - a.lng) * t }
  })
}

const alike = (a: readonly Point[], b: readonly Point[]) => a.every((point, index) => km(point, b[index]) <= SAME_KM)

// For each thread, the first thread whose path runs along the very same line by the same way of travel, or its
// own index when it's the only one. Only exact paths count, since a hanging string is never drawn twice the same
export function twinsOf(threads: readonly Traced[]): number[] {
  const sampled = threads.map(thread => thread.exact && thread.path && thread.path.length > 1
    ? samples(thread.path)
    : null)

  // A thread joins the group of the first one it matches, so a chain of near matches stays one group
  const roots: number[] = []
  for (const [index, mine] of sampled.entries()) {
    const twin = mine
      ? sampled.findIndex((theirs, other) => other < index
        && theirs !== null
        && threads[other].kind === threads[index].kind
        && threads[other].mode === threads[index].mode
        && (alike(mine, theirs) || alike(mine, theirs.toReversed())))
      : -1

    roots.push(twin === -1
      ? index
      : roots[twin])
  }
  return roots
}
