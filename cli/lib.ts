import { openAsBlob } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { basename, extname } from 'node:path'
import { parseArgs } from 'node:util'

export type Value = string | number | boolean | null

export type Body = Record<string, Value>

export type Method = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'

export interface Form {
  fields: Record<string, string>
  files: string[]
}

export interface ApiRequest {
  method: Method
  path: string
  body?: Body
  form?: Form
}

export interface DraftPlan {
  kind: 'draft'
  source: 'flighty'
  file: string
  out: string
  homes?: string[]
  force: boolean
}

export interface ImportPlan {
  kind: 'import'
  files: string[]
  replaceStops: boolean
}

export type Plan
  = | { kind: 'request', request: ApiRequest }
    | DraftPlan
    | ImportPlan
    | { kind: 'help' }
    | { kind: 'usage', message: string }

export interface ApiResponse {
  status: number
  body: unknown
}

export interface RunOptions {
  baseUrl: string
  key: string
  fetch: typeof globalThis.fetch
}

type Arg = 'slug' | 'id' | 'direction' | 'files'

interface Command {
  usage: string
  method: Method
  args: Arg[]
  path: (args: string[]) => string
  fields?: readonly string[]
  // A flag name that isn't the field in kebab-case
  flags?: Record<string, string>
  notify?: boolean
  multipart?: boolean
}

const METHODS: Method[] = [
  'GET',
  'POST',
  'PUT',
  'PATCH',
  'DELETE',
]

const TRIP_FIELDS = [
  'title',
  'slug',
  'summary',
  'startDate',
  'endDate',
  'visibility',
  'ink',
  'stamp',
  'mode',
]
const STOP_FIELDS = [
  'name',
  'country',
  'lat',
  'lng',
  'arriveOn',
  'departOn',
  'arrivedBy',
  'base',
  'note',
]
const LEG_FIELDS = [
  'segment',
  'stopId',
  'fromName',
  'fromLat',
  'fromLng',
  'toName',
  'toLat',
  'toLng',
  'mode',
  'date',
  'label',
]
const ENTRY_FIELDS = ['date', 'title', 'stopId', 'body']
const PHOTO_FIELDS = [
  'caption',
  'stopId',
  'entryId',
  'visibility',
]
const DAY_TRIP_FIELDS = ['title', 'date', 'note']
const PIN_FIELDS = ['name', 'lat', 'lng', 'note']
const PING_FIELDS = [
  'place',
  'country',
  'lat',
  'lng',
  'note',
  'visibility',
  'pingedAt',
  'tripId',
  'stopId',
]
const DESTINATION_FIELDS = [
  'name',
  'country',
  'lat',
  'lng',
  'note',
  'visibility',
]
const PLAN_FIELDS = [
  'tripSlug',
  'title',
  'startDate',
  'endDate',
  'visibility',
]

const HEIC_EXTENSIONS = new Set(['.heic', '.heif'])

const PHOTO_TYPES: Record<string, string> = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
}

function get(usage: string, path: string): Command {
  return {
    usage,
    method: 'GET',
    args: [],
    path: () => path,
  }
}

function update(noun: string, collection: string, fields: readonly string[]): Command {
  return {
    usage: `${noun} patch <id> [flags]`,
    method: 'PATCH',
    args: ['id'],
    path: ([id]) => `/${collection}/${id}`,
    fields,
  }
}

function move(noun: string, collection: string): Command {
  return {
    usage: `${noun} move <id> up|down`,
    method: 'POST',
    args: ['id', 'direction'],
    path: ([id]) => `/${collection}/${id}/move`,
  }
}

function remove(noun: string, collection: string): Command {
  return {
    usage: `${noun} delete <id>`,
    method: 'DELETE',
    args: ['id'],
    path: ([id]) => `/${collection}/${id}`,
  }
}

const COMMANDS: Record<string, Command> = {
  'me': get('me', '/me'),
  'trips': get('trips', '/trips'),
  'trip get': {
    usage: 'trip get <slug>',
    method: 'GET',
    args: ['slug'],
    path: ([slug]) => `/trips/${slug}`,
  },
  'trip put': {
    usage: 'trip put <slug> [flags]',
    method: 'PUT',
    args: ['slug'],
    path: ([slug]) => `/trips/${slug}`,
    fields: TRIP_FIELDS,
    notify: true,
  },
  'trip patch': {
    usage: 'trip patch <slug> [flags]',
    method: 'PATCH',
    args: ['slug'],
    path: ([slug]) => `/trips/${slug}`,
    fields: TRIP_FIELDS,
    notify: true,
  },
  'trip delete': {
    usage: 'trip delete <slug>',
    method: 'DELETE',
    args: ['slug'],
    path: ([slug]) => `/trips/${slug}`,
  },

  'stop add': {
    usage: 'stop add <slug> [flags]',
    method: 'POST',
    args: ['slug'],
    path: ([slug]) => `/trips/${slug}/stops`,
    fields: STOP_FIELDS,
  },
  'stop patch': update('stop', 'stops', STOP_FIELDS),
  'stop move': move('stop', 'stops'),
  'stop delete': remove('stop', 'stops'),

  'leg add': {
    usage: 'leg add <slug> [flags]',
    method: 'POST',
    args: ['slug'],
    path: ([slug]) => `/trips/${slug}/legs`,
    fields: LEG_FIELDS,
  },
  'leg patch': update('leg', 'legs', LEG_FIELDS),
  'leg move': move('leg', 'legs'),
  'leg delete': remove('leg', 'legs'),

  'entry add': {
    usage: 'entry add <slug> [flags]',
    method: 'POST',
    args: ['slug'],
    path: ([slug]) => `/trips/${slug}/entries`,
    fields: ENTRY_FIELDS,
    notify: true,
  },
  'entry patch': update('entry', 'entries', ENTRY_FIELDS),
  'entry delete': remove('entry', 'entries'),

  'photo add': {
    usage: 'photo add <slug> <file...> [flags]',
    method: 'POST',
    args: ['slug', 'files'],
    path: ([slug]) => `/trips/${slug}/photos`,
    fields: PHOTO_FIELDS,
    notify: true,
    multipart: true,
  },
  'photo patch': update('photo', 'photos', PHOTO_FIELDS),
  'photo move': move('photo', 'photos'),
  'photo delete': remove('photo', 'photos'),

  'daytrip add': {
    usage: 'daytrip add <stop-id> [flags]',
    method: 'POST',
    args: ['id'],
    path: ([id]) => `/stops/${id}/daytrips`,
    fields: DAY_TRIP_FIELDS,
  },
  'daytrip patch': update('daytrip', 'daytrips', DAY_TRIP_FIELDS),
  'daytrip move': move('daytrip', 'daytrips'),
  'daytrip delete': remove('daytrip', 'daytrips'),

  'pin add': {
    usage: 'pin add <daytrip-id> [flags]',
    method: 'POST',
    args: ['id'],
    path: ([id]) => `/daytrips/${id}/pins`,
    fields: PIN_FIELDS,
  },
  'pin patch': update('pin', 'pins', PIN_FIELDS),
  'pin move': move('pin', 'pins'),
  'pin delete': remove('pin', 'pins'),

  'pings': get('pings', '/pings'),
  'ping add': {
    usage: 'ping add [flags]',
    method: 'POST',
    args: [],
    path: () => '/pings',
    fields: PING_FIELDS,
    notify: true,
  },
  'ping patch': update('ping', 'pings', PING_FIELDS),
  'ping delete': remove('ping', 'pings'),

  'someday': get('someday', '/someday'),
  'someday add': {
    usage: 'someday add [flags]',
    method: 'POST',
    args: [],
    path: () => '/someday',
    fields: DESTINATION_FIELDS,
  },
  'someday patch': update('someday', 'someday', DESTINATION_FIELDS),
  'someday delete': remove('someday', 'someday'),
  'someday plan': {
    usage: 'someday plan <id> --trip <slug> | --start-date <date> [flags]',
    method: 'POST',
    args: ['id'],
    path: ([id]) => `/someday/${id}/plan`,
    fields: PLAN_FIELDS,
    flags: { tripSlug: 'trip' },
    notify: true,
  },
}

const API_USAGE = 'api <method> <path> [--json <object>]'
const DRAFT_USAGE = 'draft flighty <csv> [--out <dir>] [--home <IATA,IATA>] [--force]'
const IMPORT_USAGE = 'import <file...> [--replace-stops]'

export const HELP = `Usage: where <command> [flags]

Commands:
${Object.values(COMMANDS).map(({ usage }) => `  ${usage}`).join('\n')}
  ${API_USAGE}
  ${DRAFT_USAGE}
  ${IMPORT_USAGE}
  help

Flags are the API fields in kebab-case:
  trip     --title --slug --summary --start-date --end-date --visibility --ink --stamp --mode
  stop     --name --country --lat --lng --arrive-on --depart-on --arrived-by --base --note
  leg      --segment --stop-id --from-name --from-lat --from-lng --to-name --to-lat --to-lng --mode --date --label
  entry    --date --title --stop-id --body
  photo    --caption --stop-id --entry-id --visibility
  daytrip  --title --date --note
  pin      --name --lat --lng --note
  ping     --place --country --lat --lng --note --visibility --pinged-at --trip-id --stop-id
  someday  --name --country --lat --lng --note --visibility
  plan     --trip <slug> for a trip that's already there, or --title --start-date --end-date --visibility
           for a new one with a single stop at the place. The title defaults to the place's name.

  --quiet          Don't tell followers. Works on trip put, trip patch, entry add, photo add, ping add
                   and someday plan.
  --json <object>  Merges a raw JSON body into any add, put or patch. Flags win over it.

photo add takes HEIC files too and sends them as JPEG.
A photo's --visibility is guests or private and holds it back further than its trip. Empty leaves it to the trip.
An empty flag sends null, so a patch can clear a field with --note ''.
A value starting with a dash goes after an equals sign, like --lng=-8.61.
The api path is relative to /api, like: where api GET /trips

Backfill:
  draft flighty writes a draft file per trip from a Flighty CSV export, into ./drafts unless --out
  says otherwise. Home airports are BRE and YYC unless --home says otherwise. A draft that's already
  there is left alone unless --force.
  import puts each draft's trip without telling followers, then adds its stops and entries. A trip
  that already has stops or entries keeps them unless --replace-stops.

Config:
  WHERE_API_URL  The site, like https://where.example
  WHERE_API_KEY  An API key from /admin/keys
`

function usage(message: string, line?: string): Plan {
  return {
    kind: 'usage',
    message: line
      ? `${message}\nUsage: where ${line}`
      : `${message}\n\n${HELP}`,
  }
}

function kebab(field: string) {
  return field.replace(/[A-Z]/g, letter => `-${letter.toLowerCase()}`)
}

function flagOf(command: Command, field: string) {
  return command.flags?.[field] ?? kebab(field)
}

function numeric(field: string) {
  return field === 'lat' || field === 'lng' || field.endsWith('Id')
}

function parseJson(text: string): Body | string {
  let value: unknown
  try {
    value = JSON.parse(text)
  }
  catch {
    return '--json must be valid JSON'
  }

  if (typeof value !== 'object' || value === null || Array.isArray(value))
    return '--json must be a JSON object'

  return value as Body
}

function buildBody(command: Command, values: Record<string, string | boolean | undefined>): Body | string {
  let body: Body = {}
  if (typeof values.json === 'string') {
    const parsed = parseJson(values.json)
    if (typeof parsed === 'string')
      return parsed

    body = parsed
  }

  for (const field of command.fields ?? []) {
    const flag = flagOf(command, field)
    const value = values[flag]
    if (typeof value !== 'string')
      continue

    if (value === '') {
      body[field] = null
      continue
    }

    if (!numeric(field)) {
      body[field] = value
      continue
    }

    const number = Number(value)
    if (!Number.isFinite(number))
      return `--${flag} needs a number`

    body[field] = number
  }

  if (values.quiet)
    body.notify = false

  return body
}

function formOf(body: Body, files: string[]): Form {
  const fields: Record<string, string> = {}
  for (const [name, value] of Object.entries(body)) {
    if (value !== null)
      fields[name] = String(value)
  }

  return { fields, files }
}

function planApi(argv: string[]): Plan {
  let parsed
  try {
    parsed = parseArgs({
      args: argv,
      options: {
        json: { type: 'string' },
        help: { type: 'boolean' },
      },
      allowPositionals: true,
    })
  }
  catch (error) {
    return usage((error as Error).message, API_USAGE)
  }

  if (parsed.values.help)
    return { kind: 'help' }

  const [method, path, ...rest] = parsed.positionals
  if (!method || !path || rest.length)
    return usage('Needs a method and a path.', API_USAGE)

  const upper = method.toUpperCase() as Method
  if (!METHODS.includes(upper))
    return usage(`Unknown method: ${method}`, API_USAGE)

  const request: ApiRequest = { method: upper, path: `/${path.replace(/^\/+/, '')}` }
  if (parsed.values.json !== undefined) {
    const body = parseJson(parsed.values.json)
    if (typeof body === 'string')
      return usage(body, API_USAGE)

    request.body = body
  }

  return { kind: 'request', request }
}

function planDraft(argv: string[]): Plan {
  let parsed
  try {
    parsed = parseArgs({
      args: argv,
      options: {
        out: { type: 'string' },
        home: { type: 'string' },
        force: { type: 'boolean' },
        help: { type: 'boolean' },
      },
      allowPositionals: true,
    })
  }
  catch (error) {
    return usage((error as Error).message, DRAFT_USAGE)
  }

  const { values, positionals } = parsed
  if (values.help)
    return { kind: 'help' }

  const [source, file, ...rest] = positionals
  if (!source)
    return usage('Missing source.', DRAFT_USAGE)

  if (source !== 'flighty')
    return usage(`Unknown source: ${source}`, DRAFT_USAGE)

  if (!file)
    return usage('Missing csv.', DRAFT_USAGE)

  if (rest.length)
    return usage(`Too many arguments: ${rest.join(' ')}`, DRAFT_USAGE)

  const draft: DraftPlan = {
    kind: 'draft',
    source,
    file,
    out: values.out || 'drafts',
    force: Boolean(values.force),
  }

  if (values.home !== undefined) {
    const homes = values.home.split(',').map(code => code.trim().toUpperCase())
    const bad = homes.filter(code => !/^[A-Z]{3}$/.test(code))
    if (bad.length)
      return usage(`Not an airport code: ${bad.join(', ') || values.home}`, DRAFT_USAGE)

    draft.homes = homes
  }

  return draft
}

function planImport(argv: string[]): Plan {
  let parsed
  try {
    parsed = parseArgs({
      args: argv,
      options: {
        'replace-stops': { type: 'boolean' },
        'help': { type: 'boolean' },
      },
      allowPositionals: true,
    })
  }
  catch (error) {
    return usage((error as Error).message, IMPORT_USAGE)
  }

  const { values, positionals } = parsed
  if (values.help)
    return { kind: 'help' }

  if (!positionals.length)
    return usage('Missing files.', IMPORT_USAGE)

  return {
    kind: 'import',
    files: positionals,
    replaceStops: Boolean(values['replace-stops']),
  }
}

export function plan(argv: string[]): Plan {
  const [noun, verb] = argv
  if (noun === undefined || noun === 'help' || noun === '--help' || noun === '-h')
    return { kind: 'help' }

  if (noun === 'api')
    return planApi(argv.slice(1))

  if (noun === 'draft')
    return planDraft(argv.slice(1))

  if (noun === 'import')
    return planImport(argv.slice(1))

  // Two words win, so `someday add` isn't read as the `someday` list with a stray word.
  const name = Object.hasOwn(COMMANDS, `${noun} ${verb}`)
    ? `${noun} ${verb}`
    : noun
  if (!Object.hasOwn(COMMANDS, name))
    return usage(`Unknown command: ${argv.slice(0, 2).join(' ')}`)

  const command = COMMANDS[name]

  const options: Record<string, { type: 'string' | 'boolean' }> = {
    help: { type: 'boolean' },
  }
  for (const field of command.fields ?? [])
    options[flagOf(command, field)] = { type: 'string' }

  if (command.fields)
    options.json = { type: 'string' }

  if (command.notify)
    options.quiet = { type: 'boolean' }

  let parsed
  try {
    parsed = parseArgs({
      args: argv.slice(name.split(' ').length),
      options,
      allowPositionals: true,
    })
  }
  catch (error) {
    return usage((error as Error).message, command.usage)
  }

  if (parsed.values.help)
    return { kind: 'help' }

  // Check the positionals against what the command takes, so a stray word never ends up in a path.
  const { positionals } = parsed
  const args: string[] = []
  for (const [index, arg] of command.args.entries()) {
    if (arg === 'files')
      break

    const value = positionals[index]
    if (value === undefined)
      return usage(`Missing ${arg}.`, command.usage)

    if (arg === 'id' && !/^[1-9]\d*$/.test(value))
      return usage(`Not an id: ${value}`, command.usage)

    if (arg === 'direction' && value !== 'up' && value !== 'down')
      return usage(`Direction must be up or down, not ${value}`, command.usage)

    args.push(arg === 'slug'
      ? encodeURIComponent(value)
      : value)
  }

  const rest = positionals.slice(args.length)
  const takesFiles = command.args.includes('files')
  if (takesFiles && !rest.length)
    return usage('Missing files.', command.usage)

  if (!takesFiles && rest.length)
    return usage(`Too many arguments: ${rest.join(' ')}`, command.usage)

  const request: ApiRequest = {
    method: command.method,
    path: command.path(args),
  }

  if (command.args.includes('direction'))
    request.body = { direction: args[command.args.indexOf('direction')] }

  if (command.fields) {
    const body = buildBody(command, parsed.values)
    if (typeof body === 'string')
      return usage(body, command.usage)

    if (command.multipart)
      request.form = formOf(body, rest)
    else
      request.body = body
  }

  return { kind: 'request', request }
}

async function formData({ fields, files }: Form) {
  const form = new FormData()
  for (const [name, value] of Object.entries(fields))
    form.append(name, value)

  // The server checks the file type, so it has to come from the extension.
  for (const file of files) {
    const extension = extname(file).toLowerCase()

    // The server can't afford to decode HEIC, so it goes up as a JPEG. Loaded only when one turns up, the decoder is a slow import
    if (HEIC_EXTENSIONS.has(extension)) {
      const { heicToJpeg } = await import('./heic.ts')
      const jpeg = await heicToJpeg(await readFile(file))

      form.append('photos', new Blob([
        new Uint8Array(jpeg),
      ], { type: 'image/jpeg' }), `${basename(file, extname(file))}.jpg`)
      continue
    }

    const type = PHOTO_TYPES[extension] ?? ''
    form.append('photos', await openAsBlob(file, { type }), basename(file))
  }

  return form
}

function parseResponse(text: string): unknown {
  if (!text)
    return null

  try {
    return JSON.parse(text)
  }
  catch {
    return text
  }
}

export async function run(request: ApiRequest, options: RunOptions): Promise<ApiResponse> {
  const base = options.baseUrl.replace(/\/+$/, '')

  // Kit turns away a mutating request that has no content type or a form one as cross-site,
  // unless its Origin is the site itself. So every request says it comes from the site
  const headers: Record<string, string> = {
    authorization: `Bearer ${options.key}`,
    accept: 'application/json',
    origin: base,
  }

  let body: FormData | string | undefined
  if (request.form) {
    body = await formData(request.form)
  }
  else if (request.method !== 'GET') {
    headers['content-type'] = 'application/json'
    body = request.body
      ? JSON.stringify(request.body)
      : undefined
  }

  const url = `${base}/api${request.path}`
  const response = await options.fetch(url, { method: request.method, headers, body })

  return {
    status: response.status,
    body: parseResponse(await response.text()),
  }
}

// fetch only says "fetch failed", the reason is on the cause.
export function reason(error: unknown) {
  const { message, cause } = error as Error

  return cause instanceof Error
    ? `${message}: ${cause.message}`
    : message
}

export function errorLine({ status, body }: ApiResponse) {
  const { error, message } = (body ?? {}) as { error?: unknown, message?: unknown }
  const line = typeof error === 'string'
    ? `${status} ${error}`
    : `${status} error`

  return typeof message === 'string'
    ? `${line}: ${message}`
    : line
}
