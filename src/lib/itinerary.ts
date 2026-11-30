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
