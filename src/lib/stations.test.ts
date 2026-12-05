import { describe, expect, it } from 'vitest'
import { ladderChain, MAX_STATIONS, parseLadder } from './stations.ts'

const BUTJADINGEN = { name: 'Butjadingen', lat: 53.56, lng: 8.3 }
const BREMEN = { name: 'Bremen Hbf', lat: 53.08, lng: 8.81 }
const COPENHAGEN = { name: 'Copenhagen', lat: 55.68, lng: 12.57 }

const leg = (mode: string, label = '', date = '') => ({ id: null, mode, label, date, via: [] })

describe('parseLadder', () => {
  it('shapes the places and legs the form sent', () => {
    const raw = JSON.stringify({
      places: [
        BUTJADINGEN,
        { name: '  Bremen Hbf ', lat: null, lng: null },
        COPENHAGEN,
      ],
      legs: [
        {
          id: 4,
          mode: 'road',
          label: '',
          date: '',
          via: [
            [9.2, 53.4],
          ],
        },
        {
          id: null,
          mode: 'train',
          label: ' ICE 33 ',
          date: '2025-10-22',
          via: [],
          track: [
            [8.8, 53.1],
            [12.6, 55.7],
          ],
          ascent: 120,
        },
      ],
    })

    expect(parseLadder(raw)).toEqual({
      places: [
        BUTJADINGEN,
        { name: 'Bremen Hbf', lat: null, lng: null },
        COPENHAGEN,
      ],
      legs: [
        {
          id: 4,
          mode: 'road',
          label: '',
          date: '',
          via: [
            [9.2, 53.4],
          ],
          track: null,
          ascent: null,
        },
        {
          id: null,
          mode: 'train',
          label: 'ICE 33',
          date: '2025-10-22',
          via: [],
          track: [
            [8.8, 53.1],
            [12.6, 55.7],
          ],
          ascent: 120,
        },
      ],
    })
  })

  it('turns anything that isn\'t a ladder away', () => {
    const places = (count: number) => Array.from({ length: count }).fill(BREMEN)

    expect(parseLadder('not json')).toBeNull()
    expect(parseLadder(null)).toBeNull()
    expect(parseLadder(JSON.stringify({
      places: [BREMEN],
      legs: [],
    }))).toBeNull()
    expect(parseLadder(JSON.stringify({
      places: places(3),
      legs: [
        leg('train'),
      ],
    }))).toBeNull()
    expect(parseLadder(JSON.stringify({
      places: places(MAX_STATIONS + 3),
      legs: places(MAX_STATIONS + 2).map(() => leg('train')),
    }))).toBeNull()
  })

  it('drops coordinates that aren\'t numbers', () => {
    const raw = JSON.stringify({
      places: [
        { name: 'A', lat: '1', lng: 2 },
        BREMEN,
      ],
      legs: [
        { mode: 7 },
      ],
    })

    expect(parseLadder(raw)).toEqual({
      places: [
        { name: 'A', lat: null, lng: 2 },
        BREMEN,
      ],
      legs: [
        {
          id: null,
          mode: null,
          label: '',
          date: '',
          via: [],
          track: null,
          ascent: null,
        },
      ],
    })
  })
})

describe('ladderChain', () => {
  it('joins the places in order, each leg with its own mode, label and date', () => {
    const chain = ladderChain([BUTJADINGEN, BREMEN, COPENHAGEN], [
      leg('road'),
      leg('train', 'ICE 33', '2025-10-22'),
    ])

    expect(chain.map(each => [
      each.fromName,
      each.toName,
      each.mode,
      each.label,
      each.date,
    ])).toEqual([
      [
        'Butjadingen',
        'Bremen Hbf',
        'road',
        '',
        '',
      ],
      [
        'Bremen Hbf',
        'Copenhagen',
        'train',
        'ICE 33',
        '2025-10-22',
      ],
    ])
    expect(chain[1]).toMatchObject({
      fromLat: 53.08,
      fromLng: 8.81,
      toLat: 55.68,
      toLng: 12.57,
    })
  })
})
