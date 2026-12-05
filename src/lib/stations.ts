export interface Station {
  name: string
  lat: number
  lng: number
}

// One rung of a stretch as the form sends it. A place I typed in has no coordinates until it's looked up, and one I
// dropped on the map has no name until it's looked up the other way
export interface LadderPlace {
  name: string
  lat: number | null
  lng: number | null
}

// The leg between two rungs, with the points on the map a road leg is routed through. Its id is the leg it was, so one
// that didn't change can keep the roads it found. A track is a line I recorded, sent once when it's laid on the leg
export interface LadderLeg {
  id: number | null
  mode: string | null
  label: string
  date: string
  via: unknown[]
  track?: unknown[] | null
  ascent?: number | null
}

export interface Ladder {
  places: LadderPlace[]
  legs: LadderLeg[]
}

// More than this and the lookups, a second apart, take longer than anyone waits on a form
export const MAX_STATIONS = 20

function text(value: unknown) {
  return typeof value === 'string'
    ? value
    : ''
}

function number(value: unknown) {
  return typeof value === 'number' && Number.isFinite(value)
    ? value
    : null
}

// The stretch the form sent as JSON, or null when it isn't one: two places at least and a leg between each pair.
// Names, modes and coordinates are only shaped here. Whether they're any good is the command's to check
export function parseLadder(raw: unknown): Ladder | null {
  let value: unknown
  try {
    value = JSON.parse(text(raw))
  }
  catch {
    return null
  }

  if (!value || typeof value !== 'object')
    return null

  const { places, legs } = value as Record<string, unknown>
  if (!Array.isArray(places) || !Array.isArray(legs) || places.length < 2 || legs.length !== places.length - 1)
    return null
  if (places.length > MAX_STATIONS + 2)
    return null

  return {
    places: places.map((place: Record<string, unknown> | null) => ({
      name: text(place?.name).trim(),
      lat: number(place?.lat),
      lng: number(place?.lng),
    })),
    legs: legs.map((leg: Record<string, unknown> | null) => ({
      id: number(leg?.id),
      mode: text(leg?.mode) || null,
      label: text(leg?.label).trim(),
      date: text(leg?.date).trim(),
      via: Array.isArray(leg?.via)
        ? leg.via
        : [],
      track: Array.isArray(leg?.track)
        ? leg.track
        : null,
      ascent: number(leg?.ascent),
    })),
  }
}

// The places joined in order, each leg with how I went and its own label and date
export function ladderChain(points: readonly Station[], legs: readonly Pick<LadderLeg, 'mode' | 'label' | 'date'>[]) {
  return points.slice(1).map((end, index) => {
    const start = points[index]
    const { mode, label, date } = legs[index]

    return {
      fromName: start.name,
      fromLat: start.lat,
      fromLng: start.lng,
      toName: end.name,
      toLat: end.lat,
      toLng: end.lng,
      mode,
      label,
      date,
    }
  })
}
