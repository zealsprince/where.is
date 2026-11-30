import { describe, expect, it, vi } from 'vitest'
import { geocode, reverseGeocode } from './geocode.ts'

vi.mock('$app/env/private', () => ({ OWNER_EMAIL: 'owner@example.com' }))

function stub(response: () => Response | Promise<Response>) {
  const calls: { url: string, init?: RequestInit }[] = []
  const fetchFn = (async (url: URL | string, init?: RequestInit) => {
    calls.push({
      url: String(url),
      init,
    })
    return response()
  }) as typeof fetch
  return { calls, fetchFn }
}

describe('geocode', () => {
  it('returns the first match with its country', async () => {
    const { calls, fetchFn } = stub(() => Response.json([
      {
        lat: '47.3744489',
        lon: '8.5410422',
        address: { country: 'Switzerland' },
      },
    ]))

    expect(await geocode('Zürich', fetchFn)).toEqual({ lat: 47.3744489, lng: 8.5410422, country: 'Switzerland' })

    const url = new URL(calls[0].url)
    expect(url.origin + url.pathname).toBe('https://nominatim.openstreetmap.org/search')
    expect(url.searchParams.get('q')).toBe('Zürich')
    expect(url.searchParams.get('format')).toBe('jsonv2')
    const headers = calls[0].init?.headers as Record<string, string>
    expect(headers['User-Agent']).toBe('where.is.zealsprince.com (owner@example.com)')
    expect(headers['Accept-Language']).toBe('en')
  })

  it('returns null for no match, bad responses and network errors', async () => {
    expect(await geocode('nowhere', stub(() => Response.json([])).fetchFn)).toBeNull()
    expect(await geocode('x', stub(() => new Response('oops', { status: 500 })).fetchFn)).toBeNull()
    expect(await geocode('x', stub(() => new Response('not json')).fetchFn)).toBeNull()
    expect(await geocode('x', stub(() => {
      throw new TypeError('fetch failed')
    }).fetchFn)).toBeNull()
  })
})

describe('reverseGeocode', () => {
  it('names the town at the coordinates', async () => {
    const { calls, fetchFn } = stub(() => Response.json({
      name: 'Old Tbilisi',
      address: { city: 'Tbilisi', state: 'Tbilisi', country: 'Georgia' },
    }))

    expect(await reverseGeocode(41.69, 44.8, fetchFn)).toEqual({ place: 'Tbilisi', country: 'Georgia' })

    const url = new URL(calls[0].url)
    expect(url.origin + url.pathname).toBe('https://nominatim.openstreetmap.org/reverse')
    expect(url.searchParams.get('lat')).toBe('41.69')
    expect(url.searchParams.get('lon')).toBe('44.8')
    expect(url.searchParams.get('zoom')).toBe('10')
  })

  it('falls back through smaller and larger places to the name', async () => {
    expect(await reverseGeocode(0, 0, stub(() => Response.json({
      address: { village: 'Ushguli', county: 'Mestia' },
    })).fetchFn))
      .toEqual({ place: 'Ushguli', country: null })
    expect(await reverseGeocode(0, 0, stub(() => Response.json({ name: 'Svaneti', address: {} })).fetchFn))
      .toEqual({ place: 'Svaneti', country: null })
  })

  it('returns null for open sea, bad responses and network errors', async () => {
    expect(await reverseGeocode(0, 0, stub(() => Response.json({ error: 'Unable to geocode' })).fetchFn)).toBeNull()
    expect(await reverseGeocode(0, 0, stub(() => new Response('oops', { status: 500 })).fetchFn)).toBeNull()
    expect(await reverseGeocode(0, 0, stub(() => {
      throw new TypeError('fetch failed')
    }).fetchFn)).toBeNull()
  })
})
