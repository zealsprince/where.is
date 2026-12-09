import { describe, expect, it, vi } from 'vitest'
import { direction, endpoint, notify, patch, pathId, pick, readBody, readForm } from './api.ts'
import { ValidationError } from './trips.ts'

vi.mock('#lib/server/db/index.ts', async () => (await import('#lib/server/db/testing.ts')).testDbModule())

function jsonRequest(body: string) {
  return new Request('http://where.example/api', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body,
  })
}

async function caught(promise: Promise<unknown>) {
  const response = await endpoint(() => promise.then(() => new Response('ok')))(undefined)
  return { status: response.status, body: await response.json() }
}

describe('readBody', () => {
  it('accepts a flat object of strings, numbers, booleans and null', async () => {
    const body = {
      name: 'Porto',
      lat: 41.15,
      notify: false,
      note: null,
    }
    expect(await readBody(jsonRequest(JSON.stringify(body)))).toEqual(body)
  })

  it('rejects nested objects and arrays', async () => {
    for (const value of [
      { lat: 1 },
      [1, 2],
    ]) {
      const { status, body } = await caught(readBody(jsonRequest(JSON.stringify({ name: value }))))
      expect(status).toBe(400)
      expect(body).toMatchObject({ error: 'bad_request' })
      expect(body.message).toContain('name')
    }
  })

  it('rejects a body that isn\'t a JSON object', async () => {
    for (const raw of ['not json', '[]', '"Porto"', 'null']) {
      const { status, body } = await caught(readBody(jsonRequest(raw)))
      expect(status).toBe(400)
      expect(body.error).toBe('bad_request')
    }
  })
})

describe('readForm', () => {
  it('keeps the first string value of each field and skips files', async () => {
    const form = new FormData()
    form.append('caption', 'Harbour')
    form.append('caption', 'ignored')
    form.append('photos', new File(['x'], 'a.jpg', { type: 'image/jpeg' }))
    const request = new Request('http://where.example/api', { method: 'POST', body: form })

    const { body } = await readForm(request)
    expect(body).toEqual({ caption: 'Harbour' })
  })

  it('rejects a body that isn\'t form data', async () => {
    const { status } = await caught(readForm(jsonRequest('{}')))
    expect(status).toBe(400)
  })
})

describe('pick and patch', () => {
  it('stringifies values and leaves missing fields undefined', () => {
    expect(pick({ name: 'Porto', lat: 41.15, note: null }, ['name', 'lat', 'note', 'country'])).toEqual({
      name: 'Porto',
      lat: '41.15',
      note: null,
      country: undefined,
    })
  })

  it('fills what the body leaves out from the stored row', () => {
    const row = {
      name: 'Porto',
      lat: 41.15,
      note: 'Old',
      country: 'Portugal',
    }
    expect(patch(row, { note: null, name: 'Lisbon' }, ['name', 'lat', 'note', 'country'])).toEqual({
      name: 'Lisbon',
      lat: '41.15',
      note: null,
      country: 'Portugal',
    })
  })
})

describe('notify', () => {
  it('is quiet only for false', () => {
    expect(notify(false)).toBe(false)
    expect(notify('false')).toBe(false)
    expect(notify(undefined)).toBe(true)
    expect(notify(true)).toBe(true)
  })
})

describe('direction', () => {
  it('takes up or down and nothing else', async () => {
    expect(direction({ direction: 'up' })).toBe('up')
    expect(direction({ direction: 'down' })).toBe('down')

    const { status } = await caught(Promise.resolve().then(() => direction({ direction: 'left' })))
    expect(status).toBe(400)
  })
})

describe('pathId', () => {
  it('parses positive integers', () => {
    expect(pathId('1')).toBe(1)
    expect(pathId('42')).toBe(42)
  })

  it('turns anything else into a 404', async () => {
    for (const param of [
      '0',
      '-1',
      '1.5',
      '01',
      'abc',
      '1e3',
      '',
      '99999999999999999999',
    ]) {
      const { status, body } = await caught(Promise.resolve().then(() => pathId(param)))
      expect(status).toBe(404)
      expect(body).toEqual({ error: 'not_found' })
    }
  })
})

describe('endpoint', () => {
  it('maps a ValidationError to a 400 with its key and the English message', async () => {
    const { status, body } = await caught(Promise.reject(new ValidationError('errors.slugTaken')))
    expect(status).toBe(400)
    expect(body).toEqual({ error: 'errors.slugTaken', message: 'Another trip in this space already uses that slug.' })
  })

  it('passes a successful response through', async () => {
    const response = await endpoint(() => new Response('ok', { status: 202 }))(undefined)
    expect(response.status).toBe(202)
  })

  it('rethrows anything else', async () => {
    await expect(endpoint(() => {
      throw new Error('boom')
    })(undefined)).rejects.toThrow('boom')
  })
})
