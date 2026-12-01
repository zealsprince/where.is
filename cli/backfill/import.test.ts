import type { RunOptions } from '../lib.ts'
import type { Draft } from './draft.ts'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { importDraft, importFiles } from './import.ts'

const DRAFT: Draft = {
  slug: 'poland-2024',
  title: 'Poland',
  summary: null,
  startDate: '2024-10-11',
  endDate: '2024-10-20',
  visibility: 'private',
  mode: null,
  stops: [
    {
      name: 'Kraków',
      country: 'Poland',
      lat: 50.06,
      lng: 19.94,
      arriveOn: '2024-10-12',
      departOn: null,
      arrivedBy: null,
      note: null,
    },
    {
      name: 'Warsaw',
      country: 'Poland',
      lat: 52.23,
      lng: 21.01,
      arriveOn: null,
      departOn: '2024-10-20',
      arrivedBy: 'train',
      note: null,
    },
  ],
  entries: [],
  sources: { flights: [] },
  warnings: [],
}

interface Existing {
  created?: boolean
  visibility?: string
  look?: Record<string, string>
  stops?: number[]
  entries?: number[]
}

// Answers like the API would for one trip, and keeps each call as "METHOD /path" with its body
function server({ created = false, visibility = 'guests', look = {}, stops = [], entries = [] }: Existing = {}, failOn?: string) {
  const calls: { call: string, body: unknown }[] = []

  const fetch = vi.fn<typeof globalThis.fetch>(async (url, init) => {
    const call = `${init?.method} ${String(url).replace('https://where.example/api', '')}`
    calls.push({
      call,
      body: typeof init?.body === 'string'
        ? JSON.parse(init.body)
        : undefined,
    })

    const respond = (status: number, body?: unknown) => new Response(body === undefined
      ? null
      : JSON.stringify(body), { status })
    if (call === failOn)
      return respond(400, { error: 'errors.invalidDate', message: 'That date isn\'t valid.' })

    if (init?.method === 'PUT') {
      return respond(created
        ? 201
        : 200, { id: 1 })
    }

    if (init?.method === 'GET' && created)
      return respond(404, { error: 'not_found' })

    if (init?.method === 'GET') {
      return respond(200, {
        id: 1,
        visibility,
        ...look,
        stops: stops.map(id => ({ id })),
        entries: entries.map(id => ({ id })),
      })
    }

    if (init?.method === 'DELETE')
      return respond(204)

    return respond(201, { id: 99 })
  })

  const options: RunOptions = { baseUrl: 'https://where.example', key: 'wis_test', fetch }
  return { calls, options }
}

describe('importDraft', () => {
  it('reads the trip, puts it quietly and adds the stops in order with coordinates', async () => {
    const { calls, options } = server({ created: true })

    expect(await importDraft(DRAFT, false, options)).toBe('created, 2 stops added')
    expect(calls.map(({ call }) => call)).toEqual([
      'GET /trips/poland-2024',
      'PUT /trips/poland-2024',
      'POST /trips/poland-2024/stops',
      'POST /trips/poland-2024/stops',
    ])
    expect(calls[1].body).toEqual({
      title: 'Poland',
      summary: null,
      startDate: '2024-10-11',
      endDate: '2024-10-20',
      visibility: 'private',
      ink: null,
      stamp: null,
      mode: null,
      notify: false,
    })
    expect(calls[2].body).toEqual({
      name: 'Kraków',
      country: 'Poland',
      lat: 50.06,
      lng: 19.94,
      arriveOn: '2024-10-12',
      departOn: null,
      arrivedBy: null,
      note: null,
    })
    expect(calls[3].body).toMatchObject({ name: 'Warsaw', departOn: '2024-10-20', arrivedBy: 'train' })
  })

  it('gives a new trip the draft\'s visibility', async () => {
    const { calls, options } = server({ created: true })

    await importDraft({ ...DRAFT, visibility: 'guests' }, false, options)

    expect(calls[1].body).toMatchObject({ visibility: 'guests' })
  })

  it('keeps the visibility an existing trip already has', async () => {
    const { calls, options } = server({ visibility: 'public' })

    expect(await importDraft(DRAFT, false, options)).toBe('updated, 2 stops added')
    expect(calls[1]).toEqual({
      call: 'PUT /trips/poland-2024',
      body: expect.objectContaining({ visibility: 'public', notify: false }),
    })
  })

  it('keeps the look and mode an existing trip has, unless the draft names a mode', async () => {
    const look = { ink: 'teal', stamp: 'hex', mode: 'road' }

    const kept = server({ look })
    await importDraft(DRAFT, false, kept.options)
    expect(kept.calls[1].body).toMatchObject(look)

    const named = server({ look })
    await importDraft({ ...DRAFT, mode: 'train' }, false, named.options)
    expect(named.calls[1].body).toMatchObject({ ink: 'teal', stamp: 'hex', mode: 'train' })
  })

  it('leaves existing stops alone without --replace-stops', async () => {
    const { calls, options } = server({
      stops: [5, 6],
    })

    expect(await importDraft(DRAFT, false, options)).toBe('updated, stops left alone, 2 already there')
    expect(calls.map(({ call }) => call)).toEqual([
      'GET /trips/poland-2024',
      'PUT /trips/poland-2024',
    ])
  })

  it('deletes existing stops and posts the draft\'s with --replace-stops', async () => {
    const { calls, options } = server({
      stops: [5, 6],
    })

    expect(await importDraft(DRAFT, true, options)).toBe('updated, 2 stops replaced')
    expect(calls.map(({ call }) => call)).toEqual([
      'GET /trips/poland-2024',
      'PUT /trips/poland-2024',
      'DELETE /stops/5',
      'DELETE /stops/6',
      'POST /trips/poland-2024/stops',
      'POST /trips/poland-2024/stops',
    ])
  })

  it('treats entries like stops and posts them quietly', async () => {
    const draft: Draft = {
      ...DRAFT,
      entries: [
        { date: '2024-10-13', title: null, body: 'Rain all day.' },
      ],
    }

    const kept = server({
      stops: [5],
      entries: [8],
    })
    expect(await importDraft(draft, false, kept.options)).toBe('updated, stops left alone, 1 already there, entries left alone, 1 already there')

    const replaced = server({
      stops: [5],
      entries: [8],
    })
    expect(await importDraft(draft, true, replaced.options)).toBe('updated, 2 stops replaced, 1 entry replaced')
    expect(replaced.calls.slice(-2)).toEqual([
      { call: 'DELETE /entries/8', body: undefined },
      {
        call: 'POST /trips/poland-2024/entries',
        body: {
          date: '2024-10-13',
          title: null,
          body: 'Rain all day.',
          notify: false,
        },
      },
    ])
  })

  it('leaves the journal alone when the draft has no entries', async () => {
    const { calls, options } = server({
      entries: [8],
    })

    await importDraft(DRAFT, true, options)

    expect(calls.some(({ call }) => call.includes('entries'))).toBe(false)
  })

  it('says which step failed', async () => {
    const { options } = server({}, 'POST /trips/poland-2024/stops')

    await expect(importDraft(DRAFT, false, options)).rejects.toThrow('adding stop 1 failed with 400 errors.invalidDate: That date isn\'t valid.')
  })
})

describe('importFiles', () => {
  let dir: string

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'where-import-'))
  })

  afterEach(async () => {
    await rm(dir, { recursive: true, force: true })
  })

  it('keeps going past a bad draft and counts the failures', async () => {
    const bad = join(dir, 'bad.json')
    const good = join(dir, 'poland-2024.json')
    await writeFile(bad, JSON.stringify({ ...DRAFT, startDate: 'soon' }))
    await writeFile(good, JSON.stringify(DRAFT))

    const { calls, options } = server({ created: true })
    const ok: string[] = []
    const failed: string[] = []
    const failures = await importFiles([bad, good], false, options, {
      ok: line => ok.push(line),
      failed: line => failed.push(line),
    })

    expect(failures).toBe(1)
    expect(failed).toEqual([`${bad}: startDate must be a date like 2026-05-01`])
    expect(ok).toEqual(['poland-2024: created, 2 stops added'])
    expect(calls.map(({ call }) => call).slice(0, 2)).toEqual(['GET /trips/poland-2024', 'PUT /trips/poland-2024'])
  })
})
