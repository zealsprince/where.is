import type { LngLat, Stretch, StretchLegRow } from './stretch.svelte.ts'
import { describe, expect, it } from 'vitest'
import { StretchDraft } from './stretch.svelte.ts'

const KASLO = { name: 'Kaslo', lat: 49.9, lng: -116.9 }
const NAKUSP = { name: 'Nakusp', lat: 50.2, lng: -117.8 }

const STRETCH: Stretch = {
  key: 'arrive-2',
  segment: 'arrive',
  stopId: 2,
  start: KASLO,
  end: NAKUSP,
  mode: 'hike',
}

interface Sent {
  places: { name: string, lat: number | null, lng: number | null }[]
  legs: { id: number | null, mode: string, track?: LngLat[], ascent?: number | null }[]
}

function draftOf(chain: StretchLegRow[] = []) {
  const sent: Sent[] = []
  const draft = new StretchDraft(STRETCH, async (_, ladder) => {
    sent.push(JSON.parse(ladder))
    return null
  })
  draft.load(STRETCH, chain, null)
  return { draft, sent }
}

function row(id: number, from: typeof KASLO, to: typeof KASLO, path: LngLat[], ascent: number | null): StretchLegRow {
  return {
    id,
    fromName: from.name,
    fromLat: from.lat,
    fromLng: from.lng,
    toName: to.name,
    toLat: to.lat,
    toLng: to.lng,
    mode: 'hike',
    label: null,
    date: null,
    via: null,
    path,
    recorded: true,
    ascent,
  }
}

const HUT = { name: 'Hut', lat: 50, lng: -117.4 }

describe('laying a track', () => {
  it('ends each recorded day at a new place and sends the track with its climb', async () => {
    const { draft, sent } = draftOf()

    expect(draft.lay([
      [
        { lat: 49.9, lng: -116.9, ele: 500 },
        { lat: 50.05, lng: -117.1, ele: 900 },
        { lat: 50, lng: -117.4, ele: 600 },
      ],
      [
        { lat: 50, lng: -117.4, ele: 600 },
        { lat: 50.2, lng: -117.8, ele: 700 },
      ],
    ])).toBeNull()
    await Promise.resolve()

    expect(sent[0].places).toEqual([
      KASLO,
      { name: '', lat: 50, lng: -117.4 },
      NAKUSP,
    ])
    expect(sent[0].legs.map(leg => [leg.mode, leg.track?.length, leg.ascent])).toEqual([
      ['hike', 3, 400],
      ['hike', 2, 100],
    ])
  })

  it('waits for every place to be on the map, and for a file with a track in it', () => {
    const { draft, sent } = draftOf()
    draft.rungs[1].lat = null

    expect(draft.lay([])).toBe('errors.trackEmpty')
    expect(draft.lay([
      [
        { lat: 0, lng: 0, ele: null },
        { lat: 1, lng: 1, ele: null },
      ],
    ])).toBe('errors.trackUnplaced')
    expect(sent).toEqual([])
  })
})

describe('editing a recorded track', () => {
  it('cuts it in two where a place is dropped on it, leaving the climb unknown', async () => {
    const { draft, sent } = draftOf([
      row(7, KASLO, NAKUSP, [
        [-116.9, 49.9],
        [-117.4, 50],
        [-117.8, 50.2],
      ], 900),
    ])

    // Pulling on a recorded track drops a place, since there's nothing to bend
    expect(draft.shape?.legs[0].routed).toBe(false)

    await draft.insert(0, {
      at: [-117.41, 50.01],
    })

    expect(sent[0].legs.map(leg => [leg.id, leg.track, leg.ascent])).toEqual([
      [
        null,
        [
          [-116.9, 49.9],
          [-117.4, 50],
        ],
        null,
      ],
      [
        null,
        [
          [-117.4, 50],
          [-117.8, 50.2],
        ],
        null,
      ],
    ])
  })

  it('joins two tracks into one when the place between them goes, adding up the climbs', async () => {
    const { draft, sent } = draftOf([
      row(7, KASLO, HUT, [
        [-116.9, 49.9],
        [-117.4, 50],
      ], 900),
      row(8, HUT, NAKUSP, [
        [-117.4, 50],
        [-117.8, 50.2],
      ], 300),
    ])

    await draft.remove(1)

    expect(sent[0].legs).toEqual([
      expect.objectContaining({
        track: [
          [-116.9, 49.9],
          [-117.4, 50],
          [-117.4, 50],
          [-117.8, 50.2],
        ],
        ascent: 1200,
      }),
    ])
  })

  it('sends a forgotten track without its id or its line, so it gets routed', async () => {
    const { draft, sent } = draftOf([
      row(7, KASLO, NAKUSP, [
        [-116.9, 49.9],
        [-117.8, 50.2],
      ], 900),
    ])

    // Kept as it is, a recorded leg goes back with its id and nothing else to say about the line
    await draft.route()
    await draft.forget(0)

    expect(sent.map(each => each.legs[0])).toEqual([
      expect.not.objectContaining({
        track: expect.anything(),
      }),
      expect.not.objectContaining({
        track: expect.anything(),
      }),
    ])
    expect(sent.map(each => each.legs[0].id)).toEqual([7, null])
  })
})

describe('laying out a day trip', () => {
  const DAY: Stretch = {
    key: 'day-5',
    segment: 'day',
    stopId: null,
    dayTripId: 5,
    start: KASLO,
    end: KASLO,
    mode: 'road',
  }

  it('starts and ends at its base until I move either end', () => {
    const draft = new StretchDraft(DAY, async () => null)
    draft.load(DAY, [], null)

    expect(draft.rungs.map(rung => [rung.name, rung.fixed])).toEqual([
      ['Kaslo', false],
      ['Kaslo', false],
    ])
  })

  it('drops the places from photos in between its ends, each leg by the day trip\'s mode', async () => {
    const sent: Sent[] = []
    const draft = new StretchDraft(DAY, async (_, ladder) => {
      sent.push(JSON.parse(ladder))
      return null
    })
    draft.load(DAY, [], null)

    expect(draft.place([
      { name: '', lat: 50, lng: -117.4 },
      { name: '', lat: 50.2, lng: -117.8 },
    ])).toBeNull()
    await Promise.resolve()

    expect(sent[0].places).toEqual([
      KASLO,
      { name: '', lat: 50, lng: -117.4 },
      { name: '', lat: 50.2, lng: -117.8 },
      KASLO,
    ])
    expect(sent[0].legs.map(leg => leg.mode)).toEqual(['road', 'road', 'road'])
  })

  it('turns away more places than a route holds, before anything is sent', () => {
    const draft = new StretchDraft(DAY, async () => null)
    draft.load(DAY, [], null)

    expect(draft.place(Array.from({ length: 21 }, () => ({ name: '', lat: 1, lng: 1 })))).toBe('errors.tooManyStations')
    expect(draft.rungs).toHaveLength(2)
  })
})
