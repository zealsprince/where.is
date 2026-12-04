import { describe, expect, it } from 'vitest'
import { parseStations, stationChain, stationsOf } from './stations.ts'

const BUTJADINGEN = { name: 'Butjadingen', lat: 53.56, lng: 8.3 }
const BREMEN = { name: 'Bremen Hbf', lat: 53.08, lng: 8.81 }
const HAMBURG = { name: 'Hamburg Hbf', lat: 53.55, lng: 10.01 }
const COPENHAGEN = { name: 'Copenhagen', lat: 55.68, lng: 12.57 }

describe('parseStations', () => {
  it('splits on commas and new lines and drops the blanks', () => {
    expect(parseStations('Bremen Hbf, Hamburg Hbf,\n  Copenhagen H ,,\n')).toEqual(['Bremen Hbf', 'Hamburg Hbf', 'Copenhagen H'])
    expect(parseStations('')).toEqual([])
    expect(parseStations(null)).toEqual([])
  })
})

describe('stationChain', () => {
  it('runs from the stop before through each station into the stop, in one mode', () => {
    const chain = stationChain(BUTJADINGEN, [BREMEN, HAMBURG], COPENHAGEN, 'train')

    expect(chain.map(leg => [leg.fromName, leg.toName, leg.mode])).toEqual([
      ['Butjadingen', 'Bremen Hbf', 'train'],
      ['Bremen Hbf', 'Hamburg Hbf', 'train'],
      ['Hamburg Hbf', 'Copenhagen', 'train'],
    ])
    expect(chain[1]).toMatchObject({
      fromLat: 53.08,
      fromLng: 8.81,
      toLat: 53.55,
      toLng: 10.01,
    })
  })

  it('goes straight there with no stations, and leaves the mode out when there is none', () => {
    expect(stationChain(BUTJADINGEN, [], COPENHAGEN, null)).toEqual([
      {
        fromName: 'Butjadingen',
        fromLat: 53.56,
        fromLng: 8.3,
        toName: 'Copenhagen',
        toLat: 55.68,
        toLng: 12.57,
        mode: undefined,
      },
    ])
  })
})

describe('stationsOf', () => {
  it('reads back the stations a chain passes through', () => {
    const chain = stationChain(BUTJADINGEN, [BREMEN, HAMBURG], COPENHAGEN, 'train')

    expect(stationsOf(chain)).toBe('Bremen Hbf, Hamburg Hbf')
    expect(stationsOf(chain.slice(-1))).toBe('')
    expect(stationsOf([])).toBe('')
  })
})
