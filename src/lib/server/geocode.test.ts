import { describe, expect, it, vi } from 'vitest'
import { geocode } from './geocode.ts'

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
