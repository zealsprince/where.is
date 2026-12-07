// How strongly each trip shows on the map, from 0 to 1. A trip I've opened wins, then a card I'm pointing at, then a
// trip under way. With none of those every trip stays faded, since all of them in full is too much map to take in
// and too slow to draw

// What's left of a trip the map's attention isn't on
export const FADED = 0.22

// Below this a trip's pins shrink to dots, so only the trips I'm looking at carry numbers
export const SMALL_BELOW = 0.5

// More trips than this in play and only the newest are drawn. The rest come up when pointed at or picked. A filter
// that leaves this many or fewer draws them all
export const MAP_CAP = 10

export interface EmphasisInput {
  // Newest first, which is the order the cap keeps from
  order: readonly number[]
  focus?: number | null
  hover?: number | null
  underway?: number | null
  cap?: number
}

export type Strengths = ReadonlyMap<number, number>

export function tripStrengths({ order, focus = null, hover = null, underway = null, cap = Infinity }: EmphasisInput): Strengths {
  const spotlight = focus ?? hover ?? underway
  const capped = order.length > cap

  return new Map(order.map((id, index) => [
    id,
    id === spotlight
      ? 1
      : capped && index >= cap
        ? 0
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
