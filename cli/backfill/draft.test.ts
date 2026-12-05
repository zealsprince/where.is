import type { Draft } from './draft.ts'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { MODES as SITE_MODES } from '../../src/lib/look.ts'
import { draftLine, MODES, parseDraft, slugOf, titleOf, uniqueSlugs, writeDrafts } from './draft.ts'

// The CLI keeps its own copy of the modes, since it can't import the site's when it runs
it('knows every way the site can say I travelled', () => {
  expect(MODES).toEqual(SITE_MODES)
})

function sample(slug = 'porto-2024'): Draft {
  return {
    slug,
    title: 'Porto',
    summary: null,
    startDate: '2024-05-01',
    endDate: null,
    visibility: 'private',
    mode: 'flight',
    stops: [
      {
        name: 'Porto',
        country: 'Portugal',
        lat: 41.1496,
        lng: -8.611,
        arriveOn: '2024-05-01',
        departOn: null,
        arrivedBy: null,
        note: null,
      },
    ],
    entries: [],
    sources: {
      flights: [
        {
          date: '2024-05-01',
          flight: 'TAP 1',
          from: 'BRE',
          to: 'OPO',
        },
      ],
    },
    warnings: ['no return flight found'],
  }
}

describe('titleOf and slugOf', () => {
  it('names one stop by its city', () => {
    expect(titleOf([
      { name: 'Kraków', country: 'Poland' },
    ])).toBe('Kraków')
  })

  it('names stops in one country by the country', () => {
    expect(titleOf([
      { name: 'Kraków', country: 'Poland' },
      { name: 'Warsaw', country: 'Poland' },
    ])).toBe('Poland')
  })

  it('joins several countries with and', () => {
    expect(titleOf([
      { name: 'Kraków', country: 'Poland' },
      { name: 'Kutaisi', country: 'Georgia' },
      { name: 'Tbilisi', country: 'Georgia' },
    ])).toBe('Poland and Georgia')
    expect(titleOf([
      { name: 'Kraków', country: 'Poland' },
      { name: 'Tbilisi', country: 'Georgia' },
      { name: 'Yerevan', country: 'Armenia' },
    ])).toBe('Poland, Georgia and Armenia')
  })

  it('slugs the title the way the site does, plus the start year', () => {
    expect(slugOf('Kraków', '2026-10-12')).toBe('krakow-2026')
    expect(slugOf('Düsseldorf and Köln', '2025-01-01')).toBe('duesseldorf-and-koeln-2025')
    expect(slugOf('a'.repeat(80), '2025-01-01')).toHaveLength(64)
  })

  it('numbers repeated slugs', () => {
    expect(uniqueSlugs([
      sample(),
      sample(),
      sample(),
    ]).map(draft => draft.slug)).toEqual([
      'porto-2024',
      'porto-2024-2',
      'porto-2024-3',
    ])
  })
})

describe('parseDraft', () => {
  it('reads back a draft it wrote', () => {
    expect(parseDraft(JSON.stringify(sample()))).toEqual(sample())
  })

  it('reads a draft from before modes as having none', () => {
    const { mode: _mode, ...old } = sample()
    const stops = old.stops.map(({ arrivedBy: _arrivedBy, ...stop }) => stop)

    const draft = parseDraft(JSON.stringify({ ...old, stops }))

    expect(draft.mode).toBeNull()
    expect(draft.stops[0].arrivedBy).toBeNull()
  })

  it('refuses a mode it doesn\'t know', () => {
    const stops = [
      {
        ...sample().stops[0],
        arrivedBy: 'bike',
      },
    ]

    expect(() => parseDraft(JSON.stringify({
      ...sample(),
      mode: 'teleport',
      stops,
    })))
      .toThrow('mode must be flight, train, road, ship, hike or null; stops[0].arrivedBy must be flight, train, road, ship, hike or null')
  })

  it('lists every problem with its path', () => {
    const broken = {
      ...sample(),
      slug: 'Porto 2024',
      visibility: 'friends',
      stops: [
        {
          ...sample().stops[0],
          lat: '41',
          arriveOn: '2024-02-30',
        },
      ],
    }

    expect(() => parseDraft(JSON.stringify(broken))).toThrow(
      'slug must be lowercase letters, digits and single hyphens; '
      + 'visibility must be public, guests or private; '
      + 'stops[0].lat must be a number or null; '
      + 'stops[0].arriveOn must be a date like 2026-05-01 or null',
    )
  })

  it('says so when the file isn\'t JSON', () => {
    expect(() => parseDraft('{')).toThrow('not valid JSON')
  })
})

describe('writeDrafts', () => {
  let dir: string

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'where-drafts-'))
  })

  afterEach(async () => {
    await rm(dir, { recursive: true, force: true })
  })

  it('writes one file per draft, named by slug', async () => {
    const [written] = await writeDrafts([
      sample(),
    ], join(dir, 'drafts'), false)

    expect(written.kept).toBe(false)
    expect(written.path).toBe(join(dir, 'drafts', 'porto-2024.json'))
    expect(parseDraft(await readFile(written.path, 'utf8'))).toEqual(sample())
    expect(draftLine(written)).toBe('porto-2024  2024-05-01 to ?  1 stop  no return flight found')
  })

  it('leaves an existing file alone without force', async () => {
    const path = join(dir, 'porto-2024.json')
    await writeFile(path, 'my edits')

    const [written] = await writeDrafts([
      sample(),
    ], dir, false)

    expect(written.kept).toBe(true)
    expect(await readFile(path, 'utf8')).toBe('my edits')
    expect(draftLine(written)).toContain('kept the existing file')
  })

  it('overwrites an existing file with force', async () => {
    const path = join(dir, 'porto-2024.json')
    await writeFile(path, 'my edits')

    const [written] = await writeDrafts([
      sample(),
    ], dir, true)

    expect(written.kept).toBe(false)
    expect(parseDraft(await readFile(path, 'utf8'))).toEqual(sample())
  })
})
