import { describe, expect, it } from 'vitest'
import { flightyDrafts, journeys, parseCsv, readFlights } from './flighty.ts'

const HEADER = [
  'Date',
  'Airline',
  'Flight',
  'From',
  'To',
  'Dep Terminal',
  'Dep Gate',
  'Arr Terminal',
  'Arr Gate',
  'Canceled',
  'Diverted To',
  'Gate Departure (Scheduled)',
  'Gate Departure (Actual)',
  'Take off (Scheduled)',
  'Take off (Actual)',
  'Landing (Scheduled)',
  'Landing (Actual)',
  'Gate Arrival (Scheduled)',
  'Gate Arrival (Actual)',
  'Aircraft Type Name',
  'Tail Number',
  'PNR',
  'Seat',
  'Seat Type',
  'Cabin Class',
  'Flight Reason',
  'Notes',
  'Flight Flighty ID',
  'Airline Flighty ID',
  'Departure Airport Flighty ID',
  'Arrival Airport Flighty ID',
  'Diverted To Airport Flighty ID',
  'Aircraft Type Flighty ID',
]

interface Leg {
  date: string
  flight: string
  from: string
  to: string
  tail?: string
  takeOff?: string
  landing?: string
  actualTakeOff?: string
  actualLanding?: string
  canceled?: boolean
  notes?: string
}

function quote(value: string) {
  return /[",\n]/.test(value)
    ? `"${value.replaceAll('"', '""')}"`
    : value
}

function row(leg: Leg) {
  const [airline, number] = leg.flight.split(' ')
  const cells: Record<string, string> = {
    'Date': leg.date,
    'Airline': airline,
    'Flight': number,
    'From': leg.from,
    'To': leg.to,
    'Canceled': String(Boolean(leg.canceled)),
    'Take off (Scheduled)': leg.takeOff ?? '',
    'Take off (Actual)': leg.actualTakeOff ?? '',
    'Landing (Scheduled)': leg.landing ?? '',
    'Landing (Actual)': leg.actualLanding ?? '',
    'Tail Number': leg.tail ?? '',
    'Notes': leg.notes ?? '',
  }

  return HEADER.map(name => quote(cells[name] ?? '')).join(',')
}

const LEGS: Leg[] = [
  // Calgary to Toronto and never back
  {
    date: '2021-03-01',
    flight: 'ACA 100',
    from: 'YYC',
    to: 'YYZ',
    tail: 'CTEST1',
    takeOff: '2021-03-01T08:00',
    actualTakeOff: '2021-03-01T08:12:30',
    landing: '2021-03-01T13:40',
    actualLanding: '2021-03-01T13:51',
  },

  // Bremen to Calgary through Frankfurt, a move between homes
  {
    date: '2021-06-01',
    flight: 'DLH 1',
    from: 'BRE',
    to: 'FRA',
    tail: 'DTEST1',
    takeOff: '2021-06-01T10:00',
    landing: '2021-06-01T11:00',
  },
  {
    date: '2021-06-01',
    flight: 'DLH 2',
    from: 'FRA',
    to: 'YYC',
    tail: 'DTEST2',
    takeOff: '2021-06-01T13:00',
    landing: '2021-06-01T15:00',
    notes: 'Window, "row 30", tired',
  },

  // Helsinki through Amsterdam both ways, with a codeshare and a canceled flight
  {
    date: '2022-04-10',
    flight: 'KLM 10',
    from: 'BRE',
    to: 'AMS',
    tail: 'PTEST1',
    takeOff: '2022-04-10T09:00',
    landing: '2022-04-10T10:00',
  },
  {
    date: '2022-04-10',
    flight: 'KLM 20',
    from: 'AMS',
    to: 'HEL',
    tail: 'PTEST2',
    takeOff: '2022-04-10T13:00',
    landing: '2022-04-10T16:30',
  },
  {
    date: '2022-04-10',
    flight: 'FIN 9020',
    from: 'AMS',
    to: 'HEL',
    tail: 'PTEST2',
    takeOff: '2022-04-10T13:00',
    landing: '2022-04-10T16:30',
  },
  {
    date: '2022-04-15',
    flight: 'KLM 30',
    from: 'HEL',
    to: 'GLA',
    tail: 'PTEST3',
    takeOff: '2022-04-15T09:00',
    landing: '2022-04-15T10:30',
    canceled: true,
  },
  {
    date: '2022-04-20',
    flight: 'KLM 21',
    from: 'HEL',
    to: 'AMS',
    tail: 'PTEST4',
    takeOff: '2022-04-20T07:00',
    landing: '2022-04-20T08:15',
  },
  {
    date: '2022-04-20',
    flight: 'KLM 11',
    from: 'AMS',
    to: 'BRE',
    tail: 'PTEST5',
    takeOff: '2022-04-20T12:30',
    landing: '2022-04-20T13:20',
  },

  // Kraków, then home from Warsaw after a train
  {
    date: '2023-05-01',
    flight: 'DLH 3',
    from: 'BRE',
    to: 'FRA',
    tail: 'DTEST3',
    takeOff: '2023-05-01T07:00',
    landing: '2023-05-01T08:00',
  },
  {
    date: '2023-05-01',
    flight: 'DLH 4',
    from: 'FRA',
    to: 'KRK',
    tail: 'DTEST4',
    takeOff: '2023-05-01T10:00',
    landing: '2023-05-01T11:30',
  },
  {
    date: '2023-05-08',
    flight: 'LOT 5',
    from: 'WAW',
    to: 'FRA',
    tail: 'STEST5',
    takeOff: '2023-05-08T06:00',
    landing: '2023-05-08T08:00',
  },
  {
    date: '2023-05-08',
    flight: 'DLH 6',
    from: 'FRA',
    to: 'BRE',
    tail: 'DTEST6',
    takeOff: '2023-05-08T10:00',
    landing: '2023-05-08T11:00',
  },

  // Overnight to Frankfurt, on to Kraków, then upcoming flights with no times at all
  {
    date: '2024-10-11',
    flight: 'ACA 50',
    from: 'YYC',
    to: 'YYZ',
    tail: 'CTEST5',
    takeOff: '2024-10-11T07:30',
    actualTakeOff: '2024-10-11T07:41',
    landing: '2024-10-11T13:00',
    actualLanding: '2024-10-11T13:05',
  },
  {
    date: '2024-10-11',
    flight: 'ACA 51',
    from: 'YYZ',
    to: 'FRA',
    tail: 'CTEST6',
    takeOff: '2024-10-11T18:00',
    actualTakeOff: '2024-10-11T18:20',
    landing: '2024-10-12T07:30',
    actualLanding: '2024-10-12T07:10',
  },
  {
    date: '2024-10-12',
    flight: 'DLH 52',
    from: 'FRA',
    to: 'KRK',
    tail: 'DTEST7',
    takeOff: '2024-10-12T09:30',
    landing: '2024-10-12T11:00',
  },
  {
    date: '2024-10-12',
    flight: 'ACA 9052',
    from: 'FRA',
    to: 'KRK',
    tail: 'DTEST7',
    takeOff: '2024-10-12T09:30',
    landing: '2024-10-12T11:00',
  },
  {
    date: '2024-11-01',
    flight: 'WZZ 53',
    from: 'WAW',
    to: 'KUT',
  },
  {
    date: '2024-11-12',
    flight: 'DLH 54',
    from: 'TBS',
    to: 'MUC',
  },
  {
    date: '2024-11-12',
    flight: 'DLH 55',
    from: 'MUC',
    to: 'FRA',
  },
  {
    date: '2024-11-12',
    flight: 'ACA 56',
    from: 'FRA',
    to: 'YYC',
  },
]

const CSV = `${[
  HEADER.join(','),
  ...LEGS.map(row),
].join('\r\n')}\r\n`

function draft(slug: string) {
  const found = flightyDrafts(CSV).find(trip => trip.slug === slug)
  if (!found)
    throw new Error(`No draft ${slug}`)

  return found
}

describe('parseCsv', () => {
  it('reads quoted fields with commas, quotes and line breaks', () => {
    expect(parseCsv('a,"b, c","say ""hi""","two\nlines"\r\n1,,3,\n')).toEqual([
      ['a', 'b, c', 'say "hi"', 'two\nlines'],
      ['1', '', '3', ''],
    ])
  })

  it('fails on an unclosed quote', () => {
    expect(() => parseCsv('a,"b\n')).toThrow('quoted field')
  })
})

describe('readFlights', () => {
  it('keeps the first row of a codeshare and drops canceled flights', () => {
    const flights = readFlights(CSV)

    expect(flights.filter(flight => flight.from === 'AMS' && flight.to === 'HEL').map(flight => flight.flight)).toEqual(['KLM 20'])
    expect(flights.filter(flight => flight.from === 'FRA' && flight.to === 'KRK').map(flight => flight.flight)).toEqual(['DLH 4', 'DLH 52'])
    expect(flights.some(flight => flight.flight === 'KLM 30')).toBe(false)
  })

  it('falls back from actual to scheduled to the date', () => {
    const flights = readFlights(CSV)

    expect(flights.find(flight => flight.flight === 'ACA 100')).toMatchObject({
      takeOff: '2021-03-01T08:12:30',
      landing: '2021-03-01T13:51',
    })
    expect(flights.find(flight => flight.flight === 'DLH 1')).toMatchObject({
      takeOff: '2021-06-01T10:00',
      landing: '2021-06-01T11:00',
    })
    expect(flights.find(flight => flight.flight === 'WZZ 53')).toMatchObject({
      takeOff: '2024-11-01',
      landing: '2024-11-01',
    })
  })

  it('refuses a CSV that isn\'t a Flighty export', () => {
    expect(() => readFlights('Date,From\n2024-01-01,BRE\n')).toThrow('Not a Flighty export')
  })
})

describe('journeys', () => {
  it('joins connections within a day, hubs included, into one journey', () => {
    const list = journeys(readFlights(CSV)).map(({ from, to, flights }) => `${from}-${to} ${flights.length}`)

    expect(list).toEqual([
      'YYC-YYZ 1',
      'BRE-YYC 2',
      'BRE-HEL 2',
      'HEL-BRE 2',
      'BRE-KRK 2',
      'WAW-BRE 2',
      'YYC-KRK 3',
      'WAW-KUT 1',
      'TBS-YYC 3',
    ])
  })
})

describe('flightyDrafts', () => {
  it('makes one draft per trip and skips a journey between the two homes', () => {
    const drafts = flightyDrafts(CSV)

    expect(drafts.map(trip => trip.slug)).toEqual([
      'toronto-2021',
      'helsinki-2022',
      'poland-2023',
      'poland-and-georgia-2024',
    ])
    expect(drafts.flatMap(trip => trip.sources.flights).some(flight => flight.flight === 'DLH 2')).toBe(false)
  })

  it('makes a hub journey\'s destination the only stop', () => {
    expect(draft('helsinki-2022')).toMatchObject({
      title: 'Helsinki',
      startDate: '2022-04-10',
      endDate: '2022-04-20',
      visibility: 'private',
      summary: null,
      entries: [],
      warnings: [],
      stops: [
        {
          name: 'Helsinki',
          country: 'Finland',
          arriveOn: '2022-04-10',
          departOn: '2022-04-20',
          note: null,
        },
      ],
    })
  })

  it('adds a stop for a departure from somewhere other than the last stop', () => {
    const trip = draft('poland-and-georgia-2024')

    expect(trip.stops.map(({ name, arriveOn, departOn }) => [name, arriveOn, departOn])).toEqual([
      ['Kraków', '2024-10-12', null],
      ['Warsaw', null, '2024-11-01'],
      ['Kutaisi', '2024-11-01', null],
      ['Tbilisi', null, '2024-11-12'],
    ])
    expect(trip).toMatchObject({
      title: 'Poland and Georgia',
      startDate: '2024-10-11',
      endDate: '2024-11-12',
    })
    expect(trip.stops[0]).toMatchObject({
      lat: expect.any(Number),
      lng: expect.any(Number),
    })
  })

  it('takes the landing date from the local landing time on an overnight flight', () => {
    const trip = draft('poland-and-georgia-2024')

    expect(trip.sources.flights.slice(0, 3)).toEqual([
      {
        date: '2024-10-11',
        flight: 'ACA 50',
        from: 'YYC',
        to: 'YYZ',
      },
      {
        date: '2024-10-11',
        flight: 'ACA 51',
        from: 'YYZ',
        to: 'FRA',
      },
      {
        date: '2024-10-12',
        flight: 'DLH 52',
        from: 'FRA',
        to: 'KRK',
      },
    ])
    expect(trip.stops[0].arriveOn).toBe('2024-10-12')
  })

  it('names a trip with several stops in one country after the country', () => {
    expect(draft('poland-2023')).toMatchObject({
      title: 'Poland',
      stops: [
        { name: 'Kraków', arriveOn: '2023-05-01', departOn: null },
        { name: 'Warsaw', arriveOn: null, departOn: '2023-05-08' },
      ],
    })
  })

  it('leaves the end open and warns when no flight comes home', () => {
    expect(draft('toronto-2021')).toMatchObject({
      title: 'Toronto',
      startDate: '2021-03-01',
      endDate: null,
      stops: [
        { name: 'Toronto', arriveOn: '2021-03-01', departOn: null },
      ],
      warnings: ['no return flight found'],
    })
  })

  it('treats --home airports as the only homes', () => {
    const slugs = flightyDrafts(CSV, ['BRE']).map(trip => trip.slug)

    expect(slugs).toContain('calgary-2021')
  })

  it('fails on airports missing from the table, listing them', () => {
    const csv = [
      HEADER.join(','),
      row({
        date: '2024-01-01',
        flight: 'XX 1',
        from: 'BRE',
        to: 'ZZZ',
      }),
      row({
        date: '2024-01-02',
        flight: 'XX 2',
        from: 'ZZZ',
        to: 'QQQ',
      }),
    ].join('\n')

    expect(() => flightyDrafts(csv)).toThrow('No airport in the table for QQQ, ZZZ')
  })
})
