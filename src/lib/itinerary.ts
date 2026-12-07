// The order the front page lists them in
export const PHASES = ['now', 'next', 'past'] as const

export type Phase = typeof PHASES[number]

interface Dated {
  startDate: string
  endDate: string | null
}

interface DatedStop {
  arriveOn: string | null
  departOn: string | null
}

export const DAY_MS = 24 * 60 * 60 * 1000

// Dates are plain YYYY-MM-DD and compare as strings. The day is the server's, UTC on Fly, so near midnight it can be a day off from where I am
export function today(now: Date | string = new Date()) {
  return new Date(now).toISOString().slice(0, 10)
}

// A trip without an end date runs until its last dated stop, and for its start day when no stop has a date
export function lastDay(trip: Dated, stops: DatedStop[] = []) {
  if (trip.endDate)
    return trip.endDate

  return stops
    .flatMap(stop => [stop.arriveOn, stop.departOn])
    .reduce<string>((latest, date) => date && date > latest
      ? date
      : latest, trip.startDate)
}

export function tripPhase(trip: Dated, day: string, stops: DatedStop[] = []): Phase {
  if (trip.startDate > day)
    return 'next'

  return lastDay(trip, stops) >= day
    ? 'now'
    : 'past'
}

// The last stop I've arrived at and haven't left. On a travel day that's the one I'm arriving at
export function currentStop<Stop extends DatedStop>(stops: Stop[], day: string): Stop | null {
  return stops.findLast(stop =>
    stop.arriveOn !== null
    && stop.arriveOn <= day
    && (stop.departOn === null || stop.departOn >= day)) ?? null
}

// Soonest first for what's coming, newest first for the rest, which is the order the trips arrive in
export function byPhase<Trip extends Dated & { id: number }>(trips: Trip[], day: string, stops: (trip: Trip) => DatedStop[] = () => []) {
  const phases: Record<Phase, Trip[]> = { now: [], next: [], past: [] }
  for (const trip of trips)
    phases[tripPhase(trip, day, stops(trip))].push(trip)

  phases.next.reverse()
  return phases
}

export interface PlacedEntries<Entry> {
  // Dated before I arrived anywhere
  before: Entry[]
  byStop: Map<number, Entry[]>
  // Nothing to place them against: no stops, or none with a date
  loose: Entry[]
}

// Where each journal entry sits in the itinerary. The stop it names wins. Otherwise its date puts it at the stop I was
// at that day, the way currentStop reads it, or failing that after the last stop I'd arrived at by then. Order within
// each group is the order the entries came in
export function placeEntries<Entry extends { date: string, stopId: number | null }>(entries: readonly Entry[], stops: readonly (DatedStop & { id: number })[]): PlacedEntries<Entry> {
  const placed: PlacedEntries<Entry> = {
    before: [],
    byStop: new Map(),
    loose: [],
  }
  const ids = new Set(stops.map(stop => stop.id))
  const dated = stops.some(stop => stop.arriveOn !== null)

  for (const entry of entries) {
    const stop = entry.stopId !== null && ids.has(entry.stopId)
      ? entry.stopId
      : (currentStop([...stops], entry.date) ?? stops.findLast(({ arriveOn }) => arriveOn !== null && arriveOn <= entry.date))?.id

    if (stop !== undefined) {
      placed.byStop.set(stop, [
        ...placed.byStop.get(stop) ?? [],
        entry,
      ])
    }
    else if (dated) {
      placed.before.push(entry)
    }
    else {
      placed.loose.push(entry)
    }
  }

  return placed
}

export type Timeline<Entry, Side> = ({ kind: 'entry', entry: Entry } | { kind: 'dayTrip', dayTrip: Side })[]

// A stop's journal entries with its dated day trips slotted in by date: each one ahead of the first entry from its day
// or later, so it sits above the entry that tells it. Entries keep their order, and a day trip after every entry goes
// last. Undated ones have no place in the run and are left out for the stop's header to show
export function interleave<Entry extends { date: string }, Side extends { date: string | null }>(entries: readonly Entry[], dayTrips: readonly Side[]): Timeline<Entry, Side> {
  const waiting = dayTrips
    .filter((dayTrip): dayTrip is Side & { date: string } => dayTrip.date !== null)
    .toSorted((a, b) => a.date.localeCompare(b.date))
  const timeline: Timeline<Entry, Side> = []

  for (const entry of entries) {
    while (waiting.length && waiting[0].date <= entry.date) {
      timeline.push({
        kind: 'dayTrip',
        dayTrip: waiting.shift()!,
      })
    }

    timeline.push({ kind: 'entry', entry })
  }

  for (const dayTrip of waiting)
    timeline.push({ kind: 'dayTrip', dayTrip })

  return timeline
}
