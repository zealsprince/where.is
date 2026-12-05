import type { LngLat } from './routing.ts'
import { describe, expect, it, vi } from 'vitest'
import { MAX_WAYPOINTS, route, simplify } from './routing.ts'

vi.mock('$app/env/private', () => ({ ORS_API_KEY: undefined }))

function stub(response: unknown, ok = true) {
  const calls: { url: string, init: RequestInit }[] = []
  const fetchFn = (async (url: string, init: RequestInit) => {
    calls.push({
      url: String(url),
      init,
    })
    return {
      ok,
      json: async () => response,
    } as Response
  }) as typeof fetch
  return { calls, fetchFn }
}

function line(coordinates: LngLat[]) {
  return {
    features: [
      {
        geometry: { coordinates },
      },
    ],
  }
}

describe('route', () => {
  it('asks for the trails when I went on foot', async () => {
    const { calls, fetchFn } = stub(line([
      [-116.91, 49.91],
      [-117.2, 50.0],
    ]))
    await route([
      [-116.91, 49.91],
      [-117.2, 50.0],
    ], { fetchFn, key: 'secret', profile: 'foot-hiking' })

    expect(calls[0].url).toBe('https://api.heigit.org/openrouteservice/v2/directions/foot-hiking/geojson')
  })

  it('asks for the way by car through every point, with the key', async () => {
    const { calls, fetchFn } = stub(line([
      [-114.07, 51.05],
      [-114.5, 51.1],
      [-115.57, 51.18],
    ]))
    const path = await route([
      [-114.07, 51.05],
      [-114.5, 51.1],
      [-115.57, 51.18],
    ], { fetchFn, key: 'secret' })

    expect(path).toEqual([
      [-114.07, 51.05],
      [-114.5, 51.1],
      [-115.57, 51.18],
    ])
    expect(calls[0].url).toBe('https://api.heigit.org/openrouteservice/v2/directions/driving-car/geojson')
    expect(calls[0].init.method).toBe('POST')
    expect((calls[0].init.headers as Record<string, string>).Authorization).toBe('secret')
    expect(JSON.parse(String(calls[0].init.body))).toMatchObject({
      coordinates: [
        [-114.07, 51.05],
        [-114.5, 51.1],
        [-115.57, 51.18],
      ],
      radiuses: [-1, -1, -1],
    })
  })

  it('gives nothing without a key, so a leg draws straight', async () => {
    const { calls, fetchFn } = stub(line([
      [0, 0],
      [1, 1],
    ]))

    expect(await route([
      [0, 0],
      [1, 1],
    ], { fetchFn })).toBeNull()
    expect(calls).toHaveLength(0)
  })

  it('gives nothing when the service says no or answers nonsense', async () => {
    expect(await route([
      [0, 0],
      [1, 1],
    ], {
      ...stub({}, false),
      key: 'k',
    })).toBeNull()
    expect(await route([
      [0, 0],
      [1, 1],
    ], {
      ...stub({ features: [] }),
      key: 'k',
    })).toBeNull()
    expect(await route([
      [0, 0],
      [1, 1],
    ], {
      ...stub(line([
        [0, 0],
        ['x' as never, 1],
      ])),
      key: 'k',
    })).toBeNull()
  })

  it('doesn\'t ask with too few or too many points', async () => {
    const { calls, fetchFn } = stub(line([
      [0, 0],
      [1, 1],
    ]))
    const many = Array.from({ length: MAX_WAYPOINTS + 1 }, (_, index): LngLat => [index / 100, 0])

    expect(await route([
      [0, 0],
    ], { fetchFn, key: 'k' })).toBeNull()
    expect(await route(many, { fetchFn, key: 'k' })).toBeNull()
    expect(calls).toHaveLength(0)
  })
})

describe('simplify', () => {
  it('drops points on a straight stretch and keeps the bends and ends', () => {
    const straight: LngLat[] = Array.from({ length: 11 }, (_, index) => [index / 10, 0])
    expect(simplify(straight)).toEqual([
      [0, 0],
      [1, 0],
    ])

    const bend: LngLat[] = [
      [0, 0],
      [0.5, 0],
      [1, 0],
      [1, 0.5],
      [1, 1],
    ]
    expect(simplify(bend)).toEqual([
      [0, 0],
      [1, 0],
      [1, 1],
    ])
  })

  it('loosens until a long wiggly line fits', () => {
    const wiggle: LngLat[] = Array.from({ length: 2000 }, (_, index) => [
      index / 1000,
      index % 2
        ? 0.01
        : 0,
    ])
    const kept = simplify(wiggle)

    expect(kept.length).toBeLessThanOrEqual(400)
    expect(kept[0]).toEqual(wiggle[0])
    expect(kept.at(-1)).toEqual(wiggle.at(-1))
  })
})
