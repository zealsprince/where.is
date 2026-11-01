import type { ApiRequest } from './lib.ts'
import { describe, expect, it, vi } from 'vitest'
import { errorLine, plan, run } from './lib.ts'

function planned(argv: string[]) {
  const result = plan(argv)
  if (result.kind !== 'request')
    throw new Error(`Expected a request, got ${result.kind}`)

  return result.request
}

function stub(status: number, body?: unknown) {
  return vi.fn<typeof fetch>(async () => new Response(
    body === undefined
      ? null
      : JSON.stringify(body),
    {
      status,
      headers: { 'content-type': 'application/json' },
    },
  ))
}

describe('plan', () => {
  it('maps trip put flags and --quiet into the PUT body', () => {
    expect(planned([
      'trip',
      'put',
      'portugal-2026',
      '--title',
      'Portugal',
      '--start-date',
      '2026-05-01',
      '--visibility',
      'public',
      '--quiet',
    ])).toEqual({
      method: 'PUT',
      path: '/trips/portugal-2026',
      body: {
        title: 'Portugal',
        startDate: '2026-05-01',
        visibility: 'public',
        notify: false,
      },
    })
  })

  it('patches a trip with only the flags given', () => {
    expect(planned([
      'trip',
      'patch',
      'portugal-2026',
      '--visibility',
      'public',
      '--quiet',
    ])).toEqual({
      method: 'PATCH',
      path: '/trips/portugal-2026',
      body: { visibility: 'public', notify: false },
    })
  })

  it('sends lat and lng on a stop add as numbers', () => {
    expect(planned([
      'stop',
      'add',
      'portugal-2026',
      '--name',
      'Porto',
      '--lat',
      '41.15',
      '--lng=-8.61',
    ])).toEqual({
      method: 'POST',
      path: '/trips/portugal-2026/stops',
      body: { name: 'Porto', lat: 41.15, lng: -8.61 },
    })
  })

  it('sends ids in flags as numbers', () => {
    expect(planned([
      'entry',
      'patch',
      '7',
      '--stop-id',
      '3',
    ]).body).toEqual({ stopId: 3 })
  })

  it('turns an empty flag into null', () => {
    expect(planned([
      'stop',
      'patch',
      '12',
      '--note',
      '',
      '--lat=',
    ]).body).toEqual({ note: null, lat: null })
  })

  it('merges --json under the flags', () => {
    expect(planned([
      'pin',
      'patch',
      '4',
      '--json',
      '{"note":"old","extra":1}',
      '--note',
      'new',
    ]).body).toEqual({
      note: 'new',
      extra: 1,
    })
  })

  it('builds the direction body for a move', () => {
    expect(planned(['photo', 'move', '9', 'up'])).toEqual({
      method: 'POST',
      path: '/photos/9/move',
      body: { direction: 'up' },
    })
  })

  it('puts photo fields and files into a form', () => {
    expect(planned([
      'photo',
      'add',
      'portugal-2026',
      'a.jpg',
      'b.png',
      '--stop-id',
      '3',
      '--quiet',
    ]).form).toEqual({
      fields: { stopId: '3', notify: 'false' },
      files: ['a.jpg', 'b.png'],
    })
  })

  it('passes the api escape hatch through', () => {
    expect(planned([
      'api',
      'post',
      'trips',
      '--json',
      '{"title":"Lisbon"}',
    ])).toEqual({
      method: 'POST',
      path: '/trips',
      body: { title: 'Lisbon' },
    })
  })

  it('tells the someday list apart from someday add', () => {
    expect(planned(['someday'])).toEqual({ method: 'GET', path: '/someday' })
    expect(planned([
      'someday',
      'add',
      '--name',
      'Helsinki',
      '--lat',
      '60.17',
      '--lng',
      '24.94',
    ])).toEqual({
      method: 'POST',
      path: '/someday',
      body: { name: 'Helsinki', lat: 60.17, lng: 24.94 },
    })
  })

  it('plans a destination into a trip that\'s already there', () => {
    expect(planned([
      'someday',
      'plan',
      '4',
      '--trip',
      'baltics-2027',
    ])).toEqual({
      method: 'POST',
      path: '/someday/4/plan',
      body: { tripSlug: 'baltics-2027' },
    })
  })

  it('plans a destination into a new trip, quietly', () => {
    expect(planned([
      'someday',
      'plan',
      '4',
      '--start-date',
      '2027-06-01',
      '--end-date',
      '2027-06-10',
      '--title',
      'Finland',
      '--visibility',
      'public',
      '--quiet',
    ])).toEqual({
      method: 'POST',
      path: '/someday/4/plan',
      body: {
        startDate: '2027-06-01',
        endDate: '2027-06-10',
        title: 'Finland',
        visibility: 'public',
        notify: false,
      },
    })
  })

  it('plans a Flighty draft with its defaults', () => {
    expect(plan(['draft', 'flighty', 'export.csv'])).toEqual({
      kind: 'draft',
      source: 'flighty',
      file: 'export.csv',
      out: 'drafts',
      force: false,
    })
    expect(plan([
      'draft',
      'flighty',
      'export.csv',
      '--out',
      'elsewhere',
      '--home',
      'bre, muc',
      '--force',
    ])).toEqual({
      kind: 'draft',
      source: 'flighty',
      file: 'export.csv',
      out: 'elsewhere',
      homes: ['BRE', 'MUC'],
      force: true,
    })
  })

  it('plans an import of several drafts', () => {
    expect(plan([
      'import',
      'a.json',
      'b.json',
      '--replace-stops',
    ])).toEqual({
      kind: 'import',
      files: ['a.json', 'b.json'],
      replaceStops: true,
    })
  })

  it('answers help', () => {
    for (const argv of [
      [],
      ['help'],
      ['--help'],
      ['trip', 'put', 'x', '--help'],
    ])
      expect(plan(argv).kind).toBe('help')
  })

  it('makes an unknown command a usage error', () => {
    const result = plan(['trip', 'rename', 'x'])
    expect(result.kind).toBe('usage')
    if (result.kind === 'usage')
      expect(result.message).toContain('Unknown command: trip rename')
  })

  it('makes bad arguments usage errors', () => {
    for (const argv of [
      ['stop', 'move', '3', 'sideways'],
      ['stop', 'delete', '../trips'],
      ['stop', 'add', 'x', '--lat', 'north'],
      ['stop', 'add', 'x', '--quiet'],
      ['trip', 'get'],
      ['trip', 'get', 'a', 'b'],
      ['photo', 'add', 'x'],
      ['entry', 'add', 'x', '--json', '[1]'],
      ['api', 'FETCH', '/trips'],
      ['draft', 'google', 'x.json'],
      ['draft', 'flighty'],
      ['draft', 'flighty', 'a.csv', 'b.csv'],
      [
        'draft',
        'flighty',
        'a.csv',
        '--home',
        'Bremen',
      ],
      ['import'],
      ['import', 'a.json', '--quiet'],
      [
        'someday',
        'plan',
        'helsinki',
        '--trip',
        'x',
      ],
      [
        'someday',
        'plan',
        '4',
        '--trip-slug',
        'x',
      ],
      ['someday', 'add', '--quiet'],
      ['someday', 'list'],
    ])
      expect(plan(argv).kind).toBe('usage')
  })
})

describe('run', () => {
  const request: ApiRequest = {
    method: 'PATCH',
    path: '/stops/12',
    body: { note: null },
  }

  it('sends the bearer header and the body to the base URL', async () => {
    const fetch = stub(200, { id: 12 })
    const response = await run(request, { baseUrl: 'https://where.example/', key: 'wis_test', fetch })

    expect(response).toEqual({
      status: 200,
      body: { id: 12 },
    })
    const [url, init] = fetch.mock.calls[0]
    expect(url).toBe('https://where.example/api/stops/12')
    expect(init?.method).toBe('PATCH')
    expect(init?.headers).toMatchObject({
      'authorization': 'Bearer wis_test',
      'content-type': 'application/json',
      'origin': 'https://where.example',
    })
    expect(init?.body).toBe('{"note":null}')
  })

  it('marks a bodiless delete as JSON so Kit doesn\'t take it for a form', async () => {
    const fetch = stub(204)
    await run({ method: 'DELETE', path: '/stops/12' }, { baseUrl: 'https://where.example', key: 'wis_test', fetch })

    const [, init] = fetch.mock.calls[0]
    expect(init?.headers).toMatchObject({
      'content-type': 'application/json',
      'origin': 'https://where.example',
    })
    expect(init?.body).toBeUndefined()
  })

  it('comes back with null for a 204', async () => {
    const response = await run({ method: 'DELETE', path: '/stops/12' }, {
      baseUrl: 'https://where.example',
      key: 'wis_test',
      fetch: stub(204),
    })
    expect(response).toEqual({ status: 204, body: null })
  })

  it('returns a 400 as the error shape', async () => {
    const body = { error: 'errors.titleRequired', message: 'A title is required.' }
    const response = await run(request, {
      baseUrl: 'https://where.example',
      key: 'wis_test',
      fetch: stub(400, body),
    })

    expect(response).toEqual({ status: 400, body })
    expect(errorLine(response)).toBe('400 errors.titleRequired: A title is required.')
    expect(errorLine({
      status: 404,
      body: { error: 'not_found' },
    })).toBe('404 not_found')
  })
})
