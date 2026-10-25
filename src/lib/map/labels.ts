// a to z, then aa, ab and on, like spreadsheet columns
export function letters(index: number) {
  let rest = index + 1
  let text = ''
  while (rest > 0) {
    rest--
    text = String.fromCharCode(97 + (rest % 26)) + text
    rest = Math.floor(rest / 26)
  }
  return text
}

// Letters carry on across a stop's day trips, so every pin label stays unique within the stop
export function dayTripLabels(stopPosition: number, dayTrips: readonly { pins: readonly unknown[] }[]): string[][] {
  let next = 0
  return dayTrips.map(dayTrip => dayTrip.pins.map(() => `${stopPosition}${letters(next++)}`))
}
