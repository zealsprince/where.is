import { describe, expect, it } from 'vitest'
import { byPhase, currentStop, interleave, lastDay, placeEntries, today, tripPhase } from './itinerary.ts'

describe('interleave', () => {
  const entry = (id: number, date: string) => ({ id, date })
  const side = (id: number, date: string | null) => ({ id, date })
  const order = (timeline: ReturnType<typeof interleave<{ id: number, date: string }, { id: number, date: string | null }>>) =>
    timeline.map(item => item.kind === 'entry'
      ? `e${item.entry.id}`
      : `d${item.dayTrip.id}`)

  it('puts a day trip above the entry from its day', () => {
    const entries = [
      entry(1, '2026-11-05'),
      entry(2, '2026-11-07'),
      entry(3, '2026-11-09'),
      entry(4, '2026-11-11'),
    ]

    expect(order(interleave(entries, [
      side(9, '2026-11-09'),
    ]))).toEqual(['e1', 'e2', 'd9', 'e3', 'e4'])
  })

  it('puts one between entries ahead of the next, and one after them all last', () => {
    const entries = [
      entry(1, '2026-11-05'),
      entry(2, '2026-11-09'),
    ]

    expect(order(interleave(entries, [
      side(8, '2026-11-12'),
      side(7, '2026-11-06'),
    ]))).toEqual(['e1', 'd7', 'e2', 'd8'])
  })

  it('leaves undated day trips out', () => {
    expect(order(interleave([
      entry(1, '2026-11-05'),
    ], [
      side(9, null),
    ]))).toEqual(['e1'])
  })
})

const stop = (arriveOn: string | null, departOn: string | null) => ({ arriveOn, departOn })

describe('today', () => {
  it('is the UTC day', () => {
    expect(today('2026-05-10T23:30:00Z')).toBe('2026-05-10')
    expect(today('2026-05-10T23:30:00-05:00')).toBe('2026-05-11')
  })
})

describe('lastDay', () => {
  it('is the end date when there is one', () => {
    expect(lastDay({ startDate: '2026-05-01', endDate: '2026-05-09' }, [
      stop('2026-05-01', '2026-05-20'),
    ])).toBe('2026-05-09')
  })

  it('falls back to the last dated stop, then to the start', () => {
    const trip = { startDate: '2026-05-01', endDate: null }

    expect(lastDay(trip, [
      stop('2026-05-01', '2026-05-04'),
      stop('2026-05-04', null),
    ])).toBe('2026-05-04')
    expect(lastDay(trip, [
      stop(null, null),
    ])).toBe('2026-05-01')
    expect(lastDay(trip)).toBe('2026-05-01')
  })
})

describe('tripPhase', () => {
  const trip = { startDate: '2026-05-01', endDate: '2026-05-09' }

  it('is next before the start, now through the last day and past after it', () => {
    expect(tripPhase(trip, '2026-04-30')).toBe('next')
    expect(tripPhase(trip, '2026-05-01')).toBe('now')
    expect(tripPhase(trip, '2026-05-09')).toBe('now')
    expect(tripPhase(trip, '2026-05-10')).toBe('past')
  })

  it('keeps an open-ended trip going until its last dated stop', () => {
    const open = { startDate: '2026-05-01', endDate: null }

    expect(tripPhase(open, '2026-05-01')).toBe('now')
    expect(tripPhase(open, '2026-05-02')).toBe('past')
    expect(tripPhase(open, '2026-05-06', [
      stop('2026-05-03', '2026-05-06'),
    ])).toBe('now')
    expect(tripPhase(open, '2026-05-07', [
      stop('2026-05-03', '2026-05-06'),
    ])).toBe('past')
  })
})

describe('currentStop', () => {
  const stops = [
    {
      name: 'Lisbon',
      ...stop('2026-05-01', '2026-05-04'),
    },
    {
      name: 'Porto',
      ...stop('2026-05-04', '2026-05-07'),
    },
    {
      name: 'Braga',
      ...stop(null, null),
    },
  ]

  it('finds the stop the day falls in', () => {
    expect(currentStop(stops, '2026-05-02')?.name).toBe('Lisbon')
    expect(currentStop(stops, '2026-05-06')?.name).toBe('Porto')
  })

  it('picks the arrival on a travel day', () => {
    expect(currentStop(stops, '2026-05-04')?.name).toBe('Porto')
  })

  it('stays at a stop with no departure', () => {
    expect(currentStop([
      {
        name: 'Tbilisi',
        ...stop('2026-05-01', null),
      },
    ], '2026-06-01')?.name).toBe('Tbilisi')
  })

  it('finds nothing outside the dates or without any', () => {
    expect(currentStop(stops, '2026-04-30')).toBeNull()
    expect(currentStop(stops, '2026-05-08')).toBeNull()
    expect(currentStop([stops[2]], '2026-05-02')).toBeNull()
  })
})

describe('byPhase', () => {
  it('sorts trips into phases with the soonest upcoming trip first', () => {
    const trips = [
      { id: 4, startDate: '2026-09-01', endDate: '2026-09-05' },
      { id: 3, startDate: '2026-07-01', endDate: '2026-07-05' },
      { id: 2, startDate: '2026-05-01', endDate: '2026-05-09' },
      { id: 1, startDate: '2025-03-01', endDate: '2025-03-04' },
    ]

    const phases = byPhase(trips, '2026-05-03')

    expect(phases.now.map(trip => trip.id)).toEqual([2])
    expect(phases.next.map(trip => trip.id)).toEqual([3, 4])
    expect(phases.past.map(trip => trip.id)).toEqual([1])
  })

  it('asks for the stops of each trip', () => {
    const open = { id: 1, startDate: '2026-05-01', endDate: null }

    expect(byPhase([open], '2026-05-03', () => [
      stop('2026-05-02', '2026-05-04'),
    ]).now).toEqual([open])
    expect(byPhase([open], '2026-05-03').past).toEqual([open])
  })
})

describe('placeEntries', () => {
  const stops = [
    {
      id: 1,
      ...stop('2026-05-02', '2026-05-04'),
    },
    {
      id: 2,
      ...stop('2026-05-04', '2026-05-06'),
    },
    {
      id: 3,
      ...stop(null, null),
    },
  ]
  const entry = (id: number, date: string, stopId: number | null = null) => ({ id, date, stopId })
  const ids = (entries: { id: number }[] | undefined) => entries?.map(({ id }) => id)

  it('puts an entry with a stop under that stop, whatever its date', () => {
    const placed = placeEntries([
      entry(1, '2026-05-30', 1),
      entry(2, '2026-05-01', 3),
    ], stops)

    expect(ids(placed.byStop.get(1))).toEqual([1])
    expect(ids(placed.byStop.get(3))).toEqual([2])
  })

  it('places an entry without a stop at the stop I was at that day, the later one on a travel day', () => {
    const placed = placeEntries([
      entry(1, '2026-05-03'),
      entry(2, '2026-05-04'),
    ], stops)

    expect(ids(placed.byStop.get(1))).toEqual([1])
    expect(ids(placed.byStop.get(2))).toEqual([2])
  })

  it('puts an entry from between stops after the last one I had arrived at', () => {
    const placed = placeEntries([
      entry(1, '2026-05-09'),
    ], stops)

    expect(ids(placed.byStop.get(2))).toEqual([1])
  })

  it('treats a stop it names that is gone like no stop at all', () => {
    const placed = placeEntries([
      entry(1, '2026-05-03', 99),
    ], stops)

    expect(ids(placed.byStop.get(1))).toEqual([1])
  })

  it('keeps entries from before the first arrival ahead of the stops', () => {
    const placed = placeEntries([
      entry(1, '2026-04-28'),
    ], stops)

    expect(ids(placed.before)).toEqual([1])
    expect(placed.byStop.size).toBe(0)
  })

  it('leaves entries loose when no stop has a date to place them by', () => {
    expect(ids(placeEntries([
      entry(1, '2026-05-03'),
    ], [
      {
        id: 3,
        ...stop(null, null),
      },
    ]).loose)).toEqual([1])
    expect(ids(placeEntries([
      entry(1, '2026-05-03'),
    ], []).loose)).toEqual([1])
  })

  it('keeps the order the entries came in', () => {
    const placed = placeEntries([
      entry(2, '2026-05-02'),
      entry(1, '2026-05-03'),
    ], stops)

    expect(ids(placed.byStop.get(1))).toEqual([2, 1])
  })
})
