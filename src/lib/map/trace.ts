// How a picked trip plays itself out on the map: the way into each stop, then a rest there as long as I stayed

export interface TraceStep {
  // How long the way into this step's stop takes to draw, in milliseconds. Skipped when there's nothing to draw
  travel: number
  // How long the pen rests at the stop once it's there
  dwell: number
  // The stop it's heading for and resting at. Null for the way home
  stop: number | null
}

interface Stay {
  arriveOn: string | null
  departOn: string | null
}

// Every stretch takes the same time, however far it goes, so a flight over an ocean doesn't swallow the trip
const TRAVEL = 900
const HOME_TRAVEL = 1300
const PER_DAY = 450
const MIN_DWELL = 300
const MAX_DWELL = 2600
// Each turn of day trips out from a stop gets at least this long to draw, even past the longest rest
const PER_TURN = 650
// A long trip is sped up to fit, so it never plays for longer than this
const LONGEST = 16000

const dayOf = (date: string) => Date.parse(`${date}T00:00:00Z`) / 86_400_000

// The days spent at each stop: until I left it, or until I got to the next one. A stop without dates gets one
export function stayDays(stops: readonly Stay[], tripEnd: string | null = null): number[] {
  return stops.map((stop, index) => {
    const until = stop.departOn ?? stops[index + 1]?.arriveOn ?? tripEnd
    if (!stop.arriveOn || !until)
      return 1

    return Math.max(1, Math.round(dayOf(until) - dayOf(stop.arriveOn)))
  })
}

// The way out into the first stop, the way into every one after it, then the way home. turns is how many rounds of
// day trips go out from a stop, which the rest there has to fit
export function tracePlan(stops: readonly { id: number, days: number, turns?: number }[]): TraceStep[] {
  const steps: TraceStep[] = [
    ...stops.map((stop, index) => ({
      travel: index === 0
        ? HOME_TRAVEL
        : TRAVEL,
      dwell: Math.max(Math.min(MAX_DWELL, Math.max(MIN_DWELL, stop.days * PER_DAY)), (stop.turns ?? 0) * PER_TURN),
      stop: stop.id,
    })),
    { travel: HOME_TRAVEL, dwell: 0, stop: null },
  ]

  const total = steps.reduce((sum, step) => sum + step.travel + step.dwell, 0)
  if (total <= LONGEST)
    return steps

  const scale = LONGEST / total
  return steps.map(step => ({ ...step, travel: step.travel * scale, dwell: step.dwell * scale }))
}
