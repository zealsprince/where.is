import type { Draft, DraftStop, SourceFlight } from './draft.ts'
import { slugOf, titleOf, uniqueSlugs } from './draft.ts'

export interface Airport {
  city: string
  country: string
  lat: number
  lng: number
}

// The coordinates are the city centre, not the runway, because a stop pins the city on the map.
// A code that isn't here fails the draft, so I add it by hand instead of guessing.
export const AIRPORTS: Record<string, Airport> = {
  AMS: {
    city: 'Amsterdam',
    country: 'Netherlands',
    lat: 52.3676,
    lng: 4.9041,
  },
  BRE: {
    city: 'Bremen',
    country: 'Germany',
    lat: 53.0793,
    lng: 8.8017,
  },
  FRA: {
    city: 'Frankfurt',
    country: 'Germany',
    lat: 50.1109,
    lng: 8.6821,
  },
  GLA: {
    city: 'Glasgow',
    country: 'United Kingdom',
    lat: 55.8642,
    lng: -4.2518,
  },
  HEL: {
    city: 'Helsinki',
    country: 'Finland',
    lat: 60.1699,
    lng: 24.9384,
  },
  KRK: {
    city: 'Kraków',
    country: 'Poland',
    lat: 50.0614,
    lng: 19.9366,
  },
  KUT: {
    city: 'Kutaisi',
    country: 'Georgia',
    lat: 42.2716,
    lng: 42.7046,
  },
  MUC: {
    city: 'Munich',
    country: 'Germany',
    lat: 48.1374,
    lng: 11.5755,
  },
  TBS: {
    city: 'Tbilisi',
    country: 'Georgia',
    lat: 41.6938,
    lng: 44.8015,
  },
  WAW: {
    city: 'Warsaw',
    country: 'Poland',
    lat: 52.2297,
    lng: 21.0122,
  },
  YYC: {
    city: 'Calgary',
    country: 'Canada',
    lat: 51.0447,
    lng: -114.0719,
  },
  YYZ: {
    city: 'Toronto',
    country: 'Canada',
    lat: 43.6532,
    lng: -79.3832,
  },
}

// I've lived in Butjadingen and in Calgary, so Bremen and Calgary are both home.
export const HOMES = ['BRE', 'YYC']

export interface Flight {
  flight: string
  from: string
  to: string
  takeOff: string
  landing: string
}

export interface Journey {
  flights: Flight[]
  from: string
  to: string
  takeOff: string
  landing: string
}

const COLUMNS = {
  date: 'Date',
  airline: 'Airline',
  number: 'Flight',
  from: 'From',
  to: 'To',
  canceled: 'Canceled',
  divertedTo: 'Diverted To',
  scheduledTakeOff: 'Take off (Scheduled)',
  actualTakeOff: 'Take off (Actual)',
  scheduledLanding: 'Landing (Scheduled)',
  actualLanding: 'Landing (Actual)',
  tail: 'Tail Number',
} as const

const CONNECTION_MINUTES = 24 * 60

const STAMP = /^\d{4}-\d{2}-\d{2}/

export function parseCsv(text: string): string[][] {
  const rows: string[][] = []
  let row: string[] = []
  let field = ''
  let quoted = false

  const start = text.startsWith('﻿')
    ? 1
    : 0
  for (let i = start; i < text.length; i++) {
    const char = text[i]

    if (quoted) {
      if (char === '"' && text[i + 1] === '"') {
        field += '"'
        i++
      }
      else if (char === '"') {
        quoted = false
      }
      else {
        field += char
      }
      continue
    }

    switch (char) {
      case '"':
        quoted = true
        break

      case ',':
        row.push(field)
        field = ''
        break

      case '\r':
        if (text[i + 1] !== '\n')
          field += char
        break

      case '\n':
        row.push(field)
        rows.push(row)
        row = []
        field = ''
        break

      default:
        field += char
    }
  }

  if (quoted)
    throw new Error('The CSV ends inside a quoted field')

  if (field || row.length) {
    row.push(field)
    rows.push(row)
  }

  return rows.filter(cells => cells.length > 1 || cells[0] !== '')
}

export function readFlights(csv: string): Flight[] {
  const [header = [], ...rows] = parseCsv(csv)
  const missing = Object.values(COLUMNS).filter(name => !header.includes(name))
  if (missing.length)
    throw new Error(`Not a Flighty export, it has no ${missing.join(', ')} column`)

  const flights: Flight[] = []
  const seen = new Set<string>()
  for (const [index, row] of rows.entries()) {
    const cell = (key: keyof typeof COLUMNS) => row[header.indexOf(COLUMNS[key])]?.trim() ?? ''
    if (cell('canceled') === 'true')
      continue

    // Flighty leaves future flights without times, so a time falls back to the schedule and then to the date
    const date = cell('date')
    const scheduled = cell('scheduledTakeOff') || date
    const flight: Flight = {
      flight: `${cell('airline')} ${cell('number')}`.trim(),
      from: cell('from'),
      to: cell('divertedTo') || cell('to'),
      takeOff: cell('actualTakeOff') || scheduled,
      landing: cell('actualLanding') || cell('scheduledLanding') || date,
    }
    if (!flight.from || !flight.to || !STAMP.test(flight.takeOff) || !STAMP.test(flight.landing))
      throw new Error(`Row ${index + 2} needs a date, a from and a to`)

    // A codeshare is one row per airline selling the seat, all on the same plane at the same time
    const key = [
      cell('tail'),
      scheduled,
      flight.from,
      cell('to'),
    ].join('|')
    if (seen.has(key))
      continue

    seen.add(key)
    flights.push(flight)
  }

  return flights.sort((a, b) => day(a.takeOff).localeCompare(day(b.takeOff)))
}

function day(stamp: string) {
  return stamp.slice(0, 10)
}

// Flighty's times are local with no zone. I only ever subtract two times at the same airport,
// so reading both as UTC keeps the difference right.
function minutes(stamp: string) {
  const [date, time = '00:00'] = stamp.split('T')
  const [year, month, dayOfMonth] = date.split('-').map(Number)
  const [hour, minute] = time.split(':').map(Number)

  return Date.UTC(year, month - 1, dayOfMonth, hour, minute) / 60_000
}

export function journeys(flights: Flight[]): Journey[] {
  const groups: Flight[][] = []
  for (const flight of flights) {
    const group = groups[groups.length - 1]
    const last = group?.[group.length - 1]
    const connects = last
      && last.to === flight.from
      && minutes(flight.takeOff) - minutes(last.landing) <= CONNECTION_MINUTES

    if (connects)
      group.push(flight)
    else
      groups.push([flight])
  }

  return groups.map((legs) => {
    const first = legs[0]
    const last = legs[legs.length - 1]

    return {
      flights: legs,
      from: first.from,
      to: last.to,
      takeOff: first.takeOff,
      landing: last.landing,
    }
  })
}

interface OpenTrip {
  startDate: string
  stops: DraftStop[]
  flights: SourceFlight[]
  warnings: string[]
}

function stopAt(code: string, arriveOn: string | null, departOn: string | null): DraftStop {
  const { city, country, lat, lng } = AIRPORTS[code]

  return {
    name: city,
    country,
    lat,
    lng,
    arriveOn,
    departOn,
    arrivedBy: null,
    note: null,
  }
}

function finish(trip: OpenTrip, endDate: string | null): Draft {
  const title = titleOf(trip.stops)

  return {
    slug: slugOf(title, trip.startDate),
    title,
    summary: null,
    startDate: trip.startDate,
    endDate,
    visibility: 'private',
    mode: 'flight',
    stops: trip.stops,
    entries: [],
    sources: { flights: trip.flights },
    warnings: endDate
      ? trip.warnings
      : [...trip.warnings, 'no return flight found'],
  }
}

export function tripsOf(list: Journey[], homes: string[]): Draft[] {
  const home = new Set(homes)
  const drafts: Draft[] = []
  let trip: OpenTrip | null = null

  for (const journey of list) {
    const leaving = day(journey.takeOff)

    if (home.has(journey.from)) {
      if (trip)
        drafts.push(finish(trip, null))

      trip = null

      // Flying from one home to the other is moving, not travelling, so it never becomes a trip
      if (home.has(journey.to))
        continue

      trip = {
        startDate: leaving,
        stops: [],
        flights: [],
        warnings: [],
      }
    }
    else if (!trip) {
      trip = {
        startDate: leaving,
        stops: [
          stopAt(journey.from, null, leaving),
        ],
        flights: [],
        warnings: ['no outbound flight found'],
      }
    }
    else {
      // Leaving from somewhere other than the last stop means I got there by train or road
      const here = trip.stops[trip.stops.length - 1]
      const from = AIRPORTS[journey.from]
      if (here.name === from.city && here.country === from.country)
        here.departOn = leaving
      else
        trip.stops.push(stopAt(journey.from, null, leaving))
    }

    trip.flights.push(...journey.flights.map(flight => ({
      date: day(flight.takeOff),
      flight: flight.flight,
      from: flight.from,
      to: flight.to,
    })))

    if (home.has(journey.to)) {
      drafts.push(finish(trip, day(journey.landing)))
      trip = null
      continue
    }

    trip.stops.push(stopAt(journey.to, day(journey.landing), null))
  }

  if (trip)
    drafts.push(finish(trip, null))

  return drafts
}

export function flightyDrafts(csv: string, homes = HOMES): Draft[] {
  const flights = readFlights(csv)

  const codes = new Set(flights.flatMap(flight => [flight.from, flight.to]))
  const missing = [...codes].filter(code => !Object.hasOwn(AIRPORTS, code)).sort()
  if (missing.length)
    throw new Error(`No airport in the table for ${missing.join(', ')}. Add them to AIRPORTS in cli/backfill/flighty.ts.`)

  return uniqueSlugs(tripsOf(journeys(flights), homes))
}
