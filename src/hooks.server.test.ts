import type { RequestEvent } from '@sveltejs/kit'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { createApiKey, revokeApiKey } from '#lib/server/auth/apikeys.ts'
import { ensureOwner } from '#lib/server/auth/owner.ts'
import { db } from '#lib/server/db/index.ts'
import { runMigrations } from '#lib/server/db/migrate.ts'
import { handle } from './hooks.server.ts'

vi.mock('$app/env/private', () => ({
  DATABASE_PATH: ':memory:',
  OWNER_EMAIL: 'owner@example.com',
  ORIGIN: 'https://where.example',
  RESEND_API_KEY: undefined,
  EMAIL_FROM: 'test@example.com',
}))

let owner: ReturnType<typeof ensureOwner>

beforeAll(() => {
  runMigrations(db)
  owner = ensureOwner(db, 'owner@example.com')
})

function apiEvent(authorization?: string) {
  const headers = new Headers(authorization
    ? { authorization }
    : {})
  return {
    request: new Request('http://where.example/api/me', { headers }),
    route: { id: '/api/me' },
    locals: {},
  } as unknown as RequestEvent
}

async function call(event: RequestEvent) {
  const resolve = vi.fn(async () => new Response('ok'))
  const response = await handle({ event, resolve })
  return { response, resolve }
}

describe('the API gate', () => {
  it('answers 401 with a challenge when there is no key', async () => {
    const { response, resolve } = await call(apiEvent())

    expect(response.status).toBe(401)
    expect(response.headers.get('WWW-Authenticate')).toBe('Bearer')
    expect(await response.json()).toEqual({ error: 'unauthorized' })
    expect(resolve).not.toHaveBeenCalled()
  })

  it('resolves the owner for a valid key', async () => {
    const { key } = createApiKey(db, owner.id, 'script')
    const event = apiEvent(`Bearer ${key}`)
    const { response, resolve } = await call(event)

    expect(response.status).toBe(200)
    expect(resolve).toHaveBeenCalledOnce()
    expect(event.locals.user?.id).toBe(owner.id)
    expect(event.locals.locale).toBe('en')
  })

  it('answers 401 for a revoked key', async () => {
    const { key, row } = createApiKey(db, owner.id, 'old laptop')
    revokeApiKey(db, row.id, owner.id)
    const { response, resolve } = await call(apiEvent(`Bearer ${key}`))

    expect(response.status).toBe(401)
    expect(resolve).not.toHaveBeenCalled()
  })
})
