import { describe, expect, it } from 'vitest'
import { similarTrips } from './similar.ts'

const krakow = { name: 'Kraków', lat: 50.06, lng: 19.94 }
const warsaw = { name: 'Warsaw', lat: 52.23, lng: 21.01 }
const lisbon = { name: 'Lisbon', lat: 38.72, lng: -9.14 }

const trip = {
  id: 1,
  countries: ['Poland'],
  stops: [krakow, warsaw],
}

describe('similarTrips', () => {
  it('ranks the trips by the places they share and leaves out the trip itself', () => {
    const both = {
      id: 2,
      countries: ['Poland'],
      stops: [
        warsaw,
        { ...krakow, name: 'Krakow old town', lat: 50.07 },
      ],
    }
    const one = {
      id: 3,
      countries: ['Poland', 'Germany'],
      stops: [warsaw],
    }

    expect(similarTrips(trip, [trip, one, both])).toEqual([
      {
        trip: both,
        shared: ['Warsaw', 'Krakow old town'],
      },
      {
        trip: one,
        shared: ['Warsaw'],
      },
    ])
  })

  it('needs a place in common, not just a country', () => {
    const elsewhere = {
      id: 4,
      countries: ['Poland'],
      stops: [
        { name: 'Gdańsk', lat: 54.35, lng: 18.65 },
      ],
    }

    expect(similarTrips(trip, [elsewhere])).toEqual([])
  })

  it('breaks a tie on places with the countries in common, and skips places off the map', () => {
    const portugal = {
      id: 5,
      countries: ['Portugal'],
      stops: [warsaw, lisbon],
    }
    const poland = {
      id: 6,
      countries: ['Poland'],
      stops: [
        warsaw,
        { name: 'Nowhere', lat: null, lng: null },
      ],
    }

    expect(similarTrips(trip, [portugal, poland]).map(({ trip }) => trip.id)).toEqual([6, 5])
  })
})
