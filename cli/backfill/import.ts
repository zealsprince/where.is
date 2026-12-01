import type { ApiRequest, Body, RunOptions } from '../lib.ts'
import type { Draft } from './draft.ts'
import { errorLine, reason, run } from '../lib.ts'
import { count, readDraft } from './draft.ts'

interface Row {
  id: number
}

interface Rows {
  noun: string
  collection: string
  existing: Row[]
  wanted: Body[]
  add: string
}

async function send(request: ApiRequest, step: string, options: RunOptions) {
  const response = await run(request, options)
  if (response.status >= 400)
    throw new Error(`${step} failed with ${errorLine(response)}`)

  return response
}

function rows(value: unknown, key: string): Row[] {
  const list = (value as Record<string, unknown> | null)?.[key]
  if (!Array.isArray(list) || !list.every(row => typeof row?.id === 'number'))
    throw new Error(`the trip came back without ${key}`)

  return list as Row[]
}

async function replace({ noun, collection, existing, wanted, add }: Rows, replacing: boolean, options: RunOptions) {
  const plural = noun === 'entry'
    ? 'entries'
    : `${noun}s`

  if (existing.length && !replacing)
    return `${plural} left alone, ${existing.length} already there`

  for (const { id } of existing)
    await send({ method: 'DELETE', path: `/${collection}/${id}` }, `deleting ${noun} ${id}`, options)

  for (const [index, body] of wanted.entries())
    await send({ method: 'POST', path: add, body }, `adding ${noun} ${index + 1}`, options)

  return `${count(wanted.length, noun, plural)} ${existing.length ? 'replaced' : 'added'}`
}

export async function importDraft(draft: Draft, replacing: boolean, options: RunOptions) {
  const path = `/trips/${draft.slug}`

  const found = await run({ method: 'GET', path }, options)
  if (found.status >= 400 && found.status !== 404)
    throw new Error(`reading the trip failed with ${errorLine(found)}`)

  const existing = found.status === 404
    ? null
    : found.body as Record<string, unknown> | null
  const stops = existing
    ? rows(existing, 'stops')
    : []
  const entries = existing
    ? rows(existing, 'entries')
    : []

  // Once the trip exists, its visibility is whatever I set on the site. A PUT resets anything it
  // leaves out, so I send that back instead of the draft's.
  const visibility = typeof existing?.visibility === 'string'
    ? existing.visibility
    : draft.visibility

  // The look is only ever picked on the site, and a mode the draft doesn't name stays as it is there
  const kept = (key: string) => typeof existing?.[key] === 'string'
    ? existing[key]
    : null

  await send({
    method: 'PUT',
    path,
    body: {
      title: draft.title,
      summary: draft.summary,
      startDate: draft.startDate,
      endDate: draft.endDate,
      visibility,
      ink: kept('ink'),
      stamp: kept('stamp'),
      mode: draft.mode ?? kept('mode'),
      notify: false,
    },
  }, 'saving the trip', options)

  const parts = [
    existing ? 'updated' : 'created',
  ]

  // The coordinates go along with every stop so nothing gets geocoded
  parts.push(await replace({
    noun: 'stop',
    collection: 'stops',
    existing: stops,
    wanted: draft.stops.map(stop => ({
      name: stop.name,
      country: stop.country,
      lat: stop.lat,
      lng: stop.lng,
      arriveOn: stop.arriveOn,
      departOn: stop.departOn,
      arrivedBy: stop.arrivedBy,
      note: stop.note,
    })),
    add: `${path}/stops`,
  }, replacing, options))

  // A draft without entries leaves the journal alone, even with --replace-stops
  if (draft.entries.length) {
    parts.push(await replace({
      noun: 'entry',
      collection: 'entries',
      existing: entries,
      wanted: draft.entries.map(entry => ({
        date: entry.date,
        title: entry.title,
        body: entry.body,
        notify: false,
      })),
      add: `${path}/entries`,
    }, replacing, options))
  }

  return parts.join(', ')
}

export interface Report {
  ok: (line: string) => void
  failed: (line: string) => void
}

export async function importFiles(files: string[], replacing: boolean, options: RunOptions, report: Report) {
  let failures = 0

  for (const file of files) {
    let draft: Draft
    try {
      draft = await readDraft(file)
    }
    catch (error) {
      failures++
      report.failed(`${file}: ${reason(error)}`)
      continue
    }

    try {
      report.ok(`${draft.slug}: ${await importDraft(draft, replacing, options)}`)
    }
    catch (error) {
      failures++
      report.failed(`${draft.slug}: ${reason(error)}`)
    }
  }

  return failures
}
