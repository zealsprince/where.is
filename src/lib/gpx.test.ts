import { describe, expect, it } from 'vitest'
import { ascentOf, distanceOf, layTrack, parseGpx } from './gpx.ts'

function point(lat: number, lng: number, ele?: number) {
  return ele === undefined
    ? `<trkpt lat="${lat}" lon="${lng}"/>`
    : `<trkpt lon='${lng}' lat='${lat}'><ele>${ele}</ele><time>2026-08-17T08:00:00Z</time></trkpt>`
}

function gpx(...days: string[][]) {
  return `<?xml version="1.0"?>
<gpx version="1.1" creator="test"><trk><name>Hike</name>${days.map(day => `<trkseg>${day.join('')}</trkseg>`).join('')}</trk></gpx>`
}

describe('parseGpx', () => {
  it('reads every day of a track, heights included, whichever order the attributes come in', () => {
    const segments = parseGpx(gpx(
      [
        point(49.9, -116.9, 600),
        point(49.95, -117.0, 900),
      ],
      [
        point(49.95, -117.0),
        point(50.2, -117.8),
      ],
    ))

    expect(segments).toEqual([
      [
        { lat: 49.9, lng: -116.9, ele: 600 },
        { lat: 49.95, lng: -117.0, ele: 900 },
      ],
      [
        { lat: 49.95, lng: -117.0, ele: null },
        { lat: 50.2, lng: -117.8, ele: null },
      ],
    ])
  })

  it('falls back to a planned route, and gives nothing for a file without either', () => {
    expect(parseGpx('<gpx><rte><rtept lat="1" lon="2"/><rtept lat="3" lon="4"/></rte></gpx>')).toHaveLength(1)
    expect(parseGpx('<gpx><wpt lat="1" lon="2"/></gpx>')).toEqual([])
  })
})

describe('distanceOf and ascentOf', () => {
  it('measures a degree of latitude as about 111 km', () => {
    expect(distanceOf([
      { lat: 0, lng: 0 },
      { lat: 1, lng: 0 },
    ]) / 1000).toBeCloseTo(111.2, 0)
  })

  it('counts real climbs and leaves out the jitter', () => {
    const heights = [600, 602, 599, 601, 650, 640, 700, 703]
    expect(ascentOf(heights.map(ele => ({ lat: 0, lng: 0, ele })))).toBe(111)
    expect(ascentOf([
      { lat: 0, lng: 0, ele: null },
    ])).toBeNull()
  })
})

describe('layTrack', () => {
  const days = [
    [
      { lat: 0, lng: 0, ele: 0 },
      { lat: 0, lng: 1, ele: 100 },
    ],
    [
      { lat: 0, lng: 1, ele: 100 },
      { lat: 0, lng: 2, ele: 50 },
    ],
  ]

  it('makes each recorded day a leg, with a new place where each day ended', () => {
    const laid = layTrack(days, [])

    expect(laid.stops).toEqual([
      [1, 0],
    ])
    expect(laid.pieces.map(piece => piece.line)).toEqual([
      [
        [0, 0],
        [1, 0],
      ],
      [
        [1, 0],
        [2, 0],
      ],
    ])
    expect(laid.pieces.map(piece => piece.ascent)).toEqual([100, 0])
  })

  it('cuts the track at the places already between its ends', () => {
    const laid = layTrack(days, [
      { lat: 0.01, lng: 1.1 },
    ])

    expect(laid.stops).toEqual([])
    expect(laid.pieces.map(piece => piece.line)).toEqual([
      [
        [0, 0],
        [1, 0],
      ],
      [
        [1, 0],
        [2, 0],
      ],
    ])
    expect(laid.pieces.map(piece => piece.ascent)).toEqual([100, 0])
  })
})
