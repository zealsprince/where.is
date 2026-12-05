import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

interface Check<T> {
  (value: unknown, path: string, problems: string[]): T
  wants: string
}

type Checked<C> = C extends Check<infer T> ? T : never

function check<T>(wants: string, test: (value: unknown) => boolean): Check<T> {
  return Object.assign((value: unknown, path: string, problems: string[]) => {
    if (!test(value))
      problems.push(`${path} must be ${wants}`)

    return value as T
  }, { wants })
}

function isDate(value: unknown) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value))
    return false

  const [year, month, day] = value.split('-').map(Number)
  return new Date(Date.UTC(year, month - 1, day)).toISOString().slice(0, 10) === value
}

const text = check<string>('a non-empty string', value => typeof value === 'string' && value.trim() !== '')
const number = check<number>('a number', value => typeof value === 'number' && Number.isFinite(value))
const date = check<string>('a date like 2026-05-01', isDate)
const slug = check<string>('lowercase letters, digits and single hyphens', value => typeof value === 'string' && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value))
const visibility = check<'public' | 'guests' | 'private'>('public, guests or private', value => value === 'public' || value === 'guests' || value === 'private')

// A copy of MODES in src/lib/look.ts, which the CLI can't import. Change both together: a test checks they match.
export const MODES = [
  'flight',
  'train',
  'road',
  'ship',
  'hike',
] as const
const mode = check<typeof MODES[number]>(MODES.join(', '), value => MODES.includes(value as typeof MODES[number]))

function nullable<T>(inner: Check<T>): Check<T | null> {
  const wants = `${inner.wants} or null`

  return Object.assign((value: unknown, path: string, problems: string[]) => {
    if (value === null)
      return null

    const own: string[] = []
    const result = inner(value, path, own)
    if (own.length)
      problems.push(`${path} must be ${wants}`)

    return result
  }, { wants })
}

// Drafts written before a field existed leave it out, which reads the same as null
function omittable<T>(inner: Check<T | null>): Check<T | null> {
  return Object.assign((value: unknown, path: string, problems: string[]) => value === undefined
    ? null
    : inner(value, path, problems), { wants: inner.wants })
}

function list<T>(item: Check<T>): Check<T[]> {
  return Object.assign((value: unknown, path: string, problems: string[]) => {
    if (!Array.isArray(value)) {
      problems.push(`${path} must be a list`)
      return [] as T[]
    }

    return value.map((entry, index) => item(entry, `${path}[${index}]`, problems))
  }, { wants: 'a list' })
}

function record<S extends Record<string, Check<unknown>>>(shape: S): Check<{ [K in keyof S]: Checked<S[K]> }> {
  return Object.assign((value: unknown, path: string, problems: string[]) => {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) {
      problems.push(`${path || 'The draft'} must be an object`)
      return value as { [K in keyof S]: Checked<S[K]> }
    }

    const fields = value as Record<string, unknown>
    // Writing the result back is what turns a field an older draft leaves out into null
    for (const [key, field] of Object.entries(shape)) {
      fields[key] = field(fields[key], path
        ? `${path}.${key}`
        : key, problems)
    }

    return value as { [K in keyof S]: Checked<S[K]> }
  }, { wants: 'an object' })
}

const DRAFT = record({
  slug,
  title: text,
  summary: nullable(text),
  startDate: date,
  endDate: nullable(date),
  visibility,
  mode: omittable(nullable(mode)),
  stops: list(record({
    name: text,
    country: nullable(text),
    lat: nullable(number),
    lng: nullable(number),
    arriveOn: nullable(date),
    departOn: nullable(date),
    arrivedBy: omittable(nullable(mode)),
    note: nullable(text),
  })),
  entries: list(record({
    date,
    title: nullable(text),
    body: text,
  })),
  sources: record({
    flights: list(record({
      date,
      flight: text,
      from: text,
      to: text,
    })),
  }),
  warnings: list(text),
})

export type Draft = Checked<typeof DRAFT>

export type DraftStop = Draft['stops'][number]

export type DraftEntry = Draft['entries'][number]

export type SourceFlight = Draft['sources']['flights'][number]

export function parseDraft(json: string): Draft {
  let value: unknown
  try {
    value = JSON.parse(json)
  }
  catch {
    throw new Error('not valid JSON')
  }

  const problems: string[] = []
  const draft = DRAFT(value, '', problems)
  if (problems.length)
    throw new Error(problems.join('; '))

  return draft
}

export async function readDraft(path: string) {
  return parseDraft(await readFile(path, 'utf8'))
}

const GERMAN: Record<string, string> = { ä: 'ae', ö: 'oe', ü: 'ue', ß: 'ss' }

const MAX_SLUG = 64

// A copy of slugify in src/lib/server/slug.ts, which the CLI can't import. Change both together.
export function slugify(title: string) {
  return title
    .toLowerCase()
    .replace(/[äöüß]/g, char => GERMAN[char])
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, MAX_SLUG)
    .replace(/-+$/, '')
}

export function titleOf(stops: Pick<DraftStop, 'name' | 'country'>[]) {
  const cities = new Set(stops.map(stop => stop.name))
  if (cities.size === 1)
    return stops[0].name

  const countries = [
    ...new Set(stops.map(stop => stop.country ?? stop.name)),
  ]
  if (countries.length === 1)
    return countries[0]

  return `${countries.slice(0, -1).join(', ')} and ${countries[countries.length - 1]}`
}

export function slugOf(title: string, startDate: string) {
  const year = `-${startDate.slice(0, 4)}`
  const base = (slugify(title) || 'trip').slice(0, MAX_SLUG - year.length).replace(/-+$/, '')

  return `${base}${year}`
}

// Two trips to the same place in one year would write the same file, so the later one gets -2 like the site does it.
export function uniqueSlugs(drafts: Draft[]) {
  const taken = new Set<string>()
  for (const draft of drafts) {
    const base = draft.slug
    for (let n = 2; taken.has(draft.slug); n++) {
      const suffix = `-${n}`
      draft.slug = `${base.slice(0, MAX_SLUG - suffix.length).replace(/-+$/, '')}${suffix}`
    }

    taken.add(draft.slug)
  }

  return drafts
}

export interface Written {
  draft: Draft
  path: string
  kept: boolean
}

export async function writeDrafts(drafts: Draft[], dir: string, force: boolean): Promise<Written[]> {
  await mkdir(dir, { recursive: true })

  // wx refuses to touch an existing file, so my edits to a draft survive a re-run
  const written: Written[] = []
  for (const draft of drafts) {
    const path = join(dir, `${draft.slug}.json`)
    try {
      await writeFile(path, `${JSON.stringify(draft, null, 2)}\n`, {
        flag: force ? 'w' : 'wx',
      })
      written.push({ draft, path, kept: false })
    }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST')
        throw error

      written.push({ draft, path, kept: true })
    }
  }

  return written
}

export function count(n: number, noun: string, plural = `${noun}s`) {
  const word = n === 1
    ? noun
    : plural

  return `${n} ${word}`
}

export function draftLine({ draft, kept }: Written) {
  const parts = [
    draft.slug,
    `${draft.startDate} to ${draft.endDate ?? '?'}`,
    count(draft.stops.length, 'stop'),
    ...draft.warnings,
  ]
  if (kept)
    parts.push('kept the existing file')

  return parts.join('  ')
}
