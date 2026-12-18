import { describe, expect, it } from 'vitest'
import { photoSpots } from './photospots.ts'

const at = (lat: number, lng: number, time: string) => ({ lat, lng, takenAt: `2024-09-21T${time}:00` })

// A day out to Porkkala from Lauttasaari, roughly as the photos had it
const base = { lat: 60.1598, lng: 24.8802 }
const day = [
  at(60.1618, 24.8830, '10:41'),
  at(60.1619, 24.8829, '10:48'),
  at(60.1700, 24.7519, '11:42'),
  at(60.1701, 24.7520, '11:47'),
  // Out of the car window on the way
  at(60.1002, 24.4911, '12:47'),
  at(60.1001, 24.4912, '12:48'),
  at(59.9871, 24.4116, '13:12'),
  at(59.9872, 24.4114, '13:22'),
  at(59.9870, 24.4117, '13:31'),
  at(59.9873, 24.4115, '13:41'),
  at(59.9871, 24.4116, '13:51'),
  at(59.9870, 24.4118, '14:01'),
  at(59.9808, 24.3964, '15:23'),
  at(59.9809, 24.3966, '15:30'),
  at(59.9809, 24.3965, '15:38'),
  at(59.9764, 24.3987, '16:00'),
  at(59.9763, 24.3986, '16:08'),
  at(59.9763, 24.3987, '16:17'),
]

describe('photoSpots', () => {
  it('turns a day of photos into the places I stayed, in order, leaving out the base and the bursts on the road', () => {
    const spots = photoSpots(day, {
      ends: [base],
    })

    expect(spots.map(spot => [
      spot.lat.toFixed(2),
      spot.lng.toFixed(2),
      spot.count,
    ])).toEqual([
      ['60.17', '24.75', 2],
      ['59.99', '24.41', 6],
      ['59.98', '24.40', 3],
      ['59.98', '24.40', 3],
    ])
    expect(spots[1]).toMatchObject({ from: '2024-09-21T13:12:00', to: '2024-09-21T14:01:00' })
  })

  it('starts a new place after a long quiet spell, even back where I was', () => {
    const spots = photoSpots([
      at(59.9808, 24.3964, '13:00'),
      at(59.9808, 24.3964, '13:10'),
      at(59.9809, 24.3965, '15:00'),
      at(59.9809, 24.3965, '15:10'),
    ])

    expect(spots.map(spot => spot.from.slice(11, 16))).toEqual(['13:00', '15:00'])
  })

  it('reads EXIF dates as they come off the camera', () => {
    const spots = photoSpots([
      { lat: 59.98, lng: 24.39, takenAt: '2024:09:21 13:00:00' },
      { lat: 59.98, lng: 24.39, takenAt: '2024:09:21 13:10:00' },
    ])

    // Ten minutes there is only a stay if both dates were read
    expect(spots).toHaveLength(1)
  })

  it('sorts photos by when they were taken, whatever order they came in', () => {
    const spots = photoSpots(day.toReversed(), {
      ends: [base],
    })

    expect(spots[0].from).toBe('2024-09-21T11:42:00')
  })

  it('keeps the busiest places when there are more than the route holds, still in order', () => {
    const spots = photoSpots(day, {
      ends: [base],
      most: 2,
    })

    expect(spots.map(spot => [
      spot.count,
      spot.from.slice(11, 16),
    ])).toEqual([
      [6, '13:12'],
      [3, '15:23'],
    ])
  })

  it('skips points without a real position', () => {
    expect(photoSpots([
      at(0, 0, '10:00'),
      at(0, 0, '10:10'),
      at(Number.NaN, 24, '10:20'),
    ])).toEqual([])
  })
})
