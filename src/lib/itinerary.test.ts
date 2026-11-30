import { describe, expect, it } from 'vitest'
import { byPhase, currentStop, lastDay, today, tripPhase } from './itinerary.ts'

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
