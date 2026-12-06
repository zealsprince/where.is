// How strongly each trip shows on the map, from 0 to 1. A trip I've opened wins, then a card I'm pointing at, then a
// trip under way. With none of those every trip shows in full, none picked out over the others

// What's left of a trip when another one has the map's attention
export const FADED = 0.22

// Below this a trip's pins shrink to dots, so only the trips I'm looking at carry numbers
export const SMALL_BELOW = 0.5

export interface EmphasisInput {
  order: readonly number[]
  focus?: number | null
  hover?: number | null
  underway?: number | null
}

export type Strengths = ReadonlyMap<number, number>

export function tripStrengths({ order, focus = null, hover = null, underway = null }: EmphasisInput): Strengths {
  const spotlight = focus ?? hover ?? underway
  return new Map(spotlight === null
    ? []
    : order.map(id => [
        id,
        id === spotlight
          ? 1
          : FADED,
      ]))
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
