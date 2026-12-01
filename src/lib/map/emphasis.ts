// How strongly each trip shows on the map, from 0 to 1. A trip I've opened wins, then a card I'm pointing at, then the
// cards on screen in the list. With none of those every trip shows in full

// What's left of a trip when another one has the map's attention
export const FADED = 0.22

// Past the cards on screen, each card further down or up the list gives up a little more, down to this
const NEAREST = 0.55
const STEP = 0.1
const FAINTEST = 0.1

// Below this a trip's pins shrink to dots, so only the trips I'm looking at carry numbers
export const SMALL_BELOW = 0.5

export interface EmphasisInput {
  // Trip ids in the order the list shows them
  order: readonly number[]
  focus?: number | null
  hover?: number | null
  inView?: readonly number[]
}

export type Strengths = ReadonlyMap<number, number>

export function tripStrengths({ order, focus = null, hover = null, inView = [] }: EmphasisInput): Strengths {
  const strengths = new Map<number, number>()

  const spotlight = focus ?? hover
  if (spotlight !== null) {
    for (const id of order) {
      strengths.set(id, id === spotlight
        ? 1
        : FADED)
    }
    return strengths
  }

  const seen = new Set(inView)
  const shown = order.flatMap((id, index) => seen.has(id)
    ? [index]
    : [])
  if (!shown.length)
    return strengths

  for (const [index, id] of order.entries()) {
    const distance = Math.min(...shown.map(at => Math.abs(at - index)))
    // Rounded so the steps come out as the tenths they are and not 0.45000000000000007
    strengths.set(id, distance === 0
      ? 1
      : Math.max(FAINTEST, Math.round((NEAREST - STEP * (distance - 1)) * 100) / 100))
  }

  return strengths
}

// Trips the list has filtered out leave the map: no pins, no string
export function withHidden(strengths: Strengths, hidden: readonly number[]): Strengths {
  return new Map([
    ...strengths,
    ...hidden.map(id => [id, 0] as const),
  ])
}

// A trip the map doesn't know about, or a pin that belongs to none, shows in full
export function strengthOf(strengths: Strengths, tripId: number | undefined) {
  return tripId === undefined
    ? 1
    : strengths.get(tripId) ?? 1
}
