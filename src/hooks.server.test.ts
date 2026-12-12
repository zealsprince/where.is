import type { RequestEvent } from '@sveltejs/kit'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { createApiKey, revokeApiKey } from '#lib/server/auth/apikeys.ts'
import { ensureOwner } from '#lib/server/auth/owner.ts'
import { createSession } from '#lib/server/auth/sessions.ts'
import { db } from '#lib/server/db/index.ts'
import { users } from '#lib/server/db/schema.ts'
import { testGuest } from '#lib/server/db/testing.ts'
import { setMember } from '#lib/server/members.ts'
import { createTrip } from '#lib/server/trips.ts'
import { handle } from './hooks.server.ts'

vi.mock('#lib/server/db/index.ts', async () => (await import('#lib/server/db/testing.ts')).testDbModule())
vi.mock('$app/env/private', () => ({
  OWNER_EMAIL: 'owner@example.com',
  ORIGIN: 'https://where.example',
  RESEND_API_KEY: undefined,
  EMAIL_FROM: 'test@example.com',
  PHOTOS_DIR: './data/test-photos',
  S3_BUCKET: undefined,
}))

let owner: Awaited<ReturnType<typeof ensureOwner>>

beforeAll(async () => {
  owner = await ensureOwner(db, 'owner@example.com')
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
    const { key } = await createApiKey(db, owner.id, 'script')
    const event = apiEvent(`Bearer ${key}`)
    const { response, resolve } = await call(event)

    expect(response.status).toBe(200)
    expect(resolve).toHaveBeenCalledOnce()
    expect(event.locals.user?.id).toBe(owner.id)
    expect(event.locals.locale).toBe('en')
  })

  it('answers 401 for a revoked key', async () => {
    const { key, row } = await createApiKey(db, owner.id, 'old laptop')
    await revokeApiKey(db, owner, row.id)
    const { response, resolve } = await call(apiEvent(`Bearer ${key}`))

    expect(response.status).toBe(401)
    expect(resolve).not.toHaveBeenCalled()
  })
})

function pageEvent(route: string, cookies: Record<string, string>, method = 'GET') {
  return {
    request: new Request(`http://where.example${route}`, { method }),
    url: new URL(`http://where.example${route}`),
    params: {},
    route: { id: route },
    cookies: {
      get: (name: string) => cookies[name],
      set: vi.fn(),
      delete: vi.fn(),
    },
    locals: {},
  } as unknown as RequestEvent
}

describe('the size of a form', () => {
  function post(route: string, cookies: Record<string, string>, length: number) {
    const event = pageEvent(route, cookies, 'POST')
    return {
      ...event,
      request: new Request(`http://where.example${route}`, {
        method: 'POST',
        headers: {
          'content-length': String(length),
        },
      }),
    } as RequestEvent
  }

  it('turns a stranger\'s oversized form away before anything reads it', async () => {
    await expect(call(post('/login', {}, 10 * 1024 * 1024))).rejects.toMatchObject({ status: 413 })
    await expect(call(post('/theme', {}, 10 * 1024 * 1024))).rejects.toMatchObject({ status: 413 })
  })

  it('lets a form of ordinary size through', async () => {
    const { resolve } = await call(post('/login', {}, 200))
    expect(resolve).toHaveBeenCalledOnce()
  })

  it('leaves my own uploads alone, in admin, on a trip and for my passport photo', async () => {
    for (const route of ['/admin/trips/[id]', '/[[space=space]]/trips/[slug]', '/[[space=space]]']) {
      const mine = {
        session: await createSession(db, owner.id),
      }
      const { resolve } = await call(post(route, mine, 10 * 1024 * 1024))

      expect(resolve).toHaveBeenCalledOnce()
    }
  })

  it('lets an editor send a photo upload to the trip they edit, and nothing else that size', async () => {
    const theirs = await createTrip(db, owner, { title: 'Together', startDate: '2026-05-01', visibility: 'private' })
    const other = await createTrip(db, owner, { title: 'Alone', startDate: '2026-06-01', visibility: 'private' })
    const editor = await testGuest(db, owner.id, 'editor@example.com')
    const companion = await testGuest(db, owner.id, 'companion@example.com')
    await setMember(db, owner, theirs.id, editor.id, 'editor')
    await setMember(db, owner, theirs.id, companion.id, 'companion')
    const sessions = new Map([
      [editor.id, await createSession(db, editor.id)],
      [companion.id, await createSession(db, companion.id)],
    ])

    const upload = async (user: { id: number }, slug: string, action = '/addPhotos') => {
      const url = `http://where.example/trips/${slug}?${action}`
      return call({
        request: new Request(url, {
          method: 'POST',
          headers: {
            'content-length': String(10 * 1024 * 1024),
          },
        }),
        url: new URL(url),
        params: { slug },
        route: { id: '/[[space=space]]/trips/[slug]' },
        cookies: {
          get: (name: string) => name === 'session'
            ? sessions.get(user.id)
            : undefined,
          set: vi.fn(),
          delete: vi.fn(),
        },
        locals: {},
      } as unknown as RequestEvent)
    }

    expect((await upload(editor, theirs.slug)).resolve).toHaveBeenCalledOnce()
    await expect(upload(editor, theirs.slug, '/addEntry')).rejects.toMatchObject({ status: 413 })
    await expect(upload(editor, other.slug)).rejects.toMatchObject({ status: 413 })
    await expect(upload(companion, theirs.slug)).rejects.toMatchObject({ status: 413 })
  })

  it('sends every page out with framing switched off', async () => {
    const { response } = await call(pageEvent('/', {}))

    expect(response.headers.get('x-frame-options')).toBe('DENY')
    expect(response.headers.get('x-content-type-options')).toBe('nosniff')
  })
})

describe('the theme', () => {
  const SHELL = '<html lang="%lang%" data-theme="%theme%">'

  // What the hook does to the page shell on its way out
  async function shell(cookies: Record<string, string>) {
    const event = pageEvent('/', cookies)
    const { resolve } = await call(event)
    const [, options] = resolve.mock.calls[0] as unknown as Parameters<Parameters<typeof handle>[0]['resolve']>
    const html = await options!.transformPageChunk!({ html: SHELL, done: true })

    return { theme: event.locals.theme, html }
  }

  it('writes the one from the cookie into the page', async () => {
    expect(await shell({ theme: 'dark' })).toEqual({ theme: 'dark', html: '<html lang="en" data-theme="dark">' })
    expect(await shell({ theme: 'light' })).toEqual({ theme: 'light', html: '<html lang="en" data-theme="light">' })
  })

  it('is light without a cookie, or with one it does not know', async () => {
    expect(await shell({})).toEqual({ theme: 'light', html: '<html lang="en" data-theme="light">' })
    expect(await shell({ theme: '"><script>' })).toEqual({ theme: 'light', html: '<html lang="en" data-theme="light">' })
  })
})

describe('a co-owner in the admin', () => {
  function asUser(route: string, session: string, { method = 'GET', id, action }: { method?: string, id?: number, action?: string } = {}) {
    const url = `http://where.example${route.replace('[id]', String(id))}${action
      ? `?${action}`
      : ''}`
    return {
      request: new Request(url, {
        method,
        headers: {
          'content-length': String(10 * 1024 * 1024),
        },
      }),
      url: new URL(url),
      params: id === undefined
        ? {}
        : {
            id: String(id),
          },
      route: { id: route },
      cookies: {
        get: (name: string) => name === 'session'
          ? session
          : undefined,
        set: vi.fn(),
        delete: vi.fn(),
      },
      locals: {},
    } as unknown as RequestEvent
  }

  it('gets through to the trip\'s own admin page and its uploads, and to no other admin page', async () => {
    const run = await createTrip(db, owner, { title: 'Run together', startDate: '2026-05-01', visibility: 'private' })
    const other = await createTrip(db, owner, { title: 'Run alone', startDate: '2026-06-01', visibility: 'private' })
    const coowner = await testGuest(db, owner.id, 'coowner@example.com')
    const editor = await testGuest(db, owner.id, 'desk-editor@example.com')
    await setMember(db, owner, run.id, coowner.id, 'coowner')
    await setMember(db, owner, run.id, editor.id, 'editor')
    const theirs = await createSession(db, coowner.id)
    const editors = await createSession(db, editor.id)

    // The page itself decides who it's for, so the hook lets the route through for anyone
    expect((await call(asUser('/admin/trips/[id]', theirs, { id: run.id }))).resolve).toHaveBeenCalledOnce()
    for (const route of [
      '/admin',
      '/admin/trips',
      '/admin/guests',
      '/admin/someday',
      '/admin/homes',
      '/admin/invites',
      '/admin/keys',
    ])
      await expect(call(asUser(route, theirs))).rejects.toMatchObject({ status: 404 })

    expect((await call(asUser('/admin/trips/[id]', theirs, { method: 'POST', id: run.id, action: '/addPhotos' }))).resolve).toHaveBeenCalledOnce()
    await expect(call(asUser('/admin/trips/[id]', theirs, { method: 'POST', id: run.id, action: '/setMember' }))).rejects.toMatchObject({ status: 413 })
    await expect(call(asUser('/admin/trips/[id]', theirs, { method: 'POST', id: other.id, action: '/addPhotos' }))).rejects.toMatchObject({ status: 413 })
    await expect(call(asUser('/admin/trips/[id]', editors, { method: 'POST', id: run.id, action: '/addPhotos' }))).rejects.toMatchObject({ status: 413 })
  })
})

describe('looking at the site as someone else', () => {
  const asOwner = async (view: string) => ({
    session: await createSession(db, owner.id),
    view_as: view,
  })

  it('turns me into a guest, or into nobody, for every page', async () => {
    const guest = pageEvent('/', await asOwner('guest'))
    await call(guest)
    expect(guest.locals).toMatchObject({
      viewingAs: 'guest',
      user: { id: owner.id, role: 'guest' },
    })

    const visitor = pageEvent('/', await asOwner('public'))
    await call(visitor)
    expect(visitor.locals).toMatchObject({ viewingAs: 'public', user: null })
  })

  it('shuts admin the way it is shut for them', async () => {
    await expect(call(pageEvent('/admin', await asOwner('guest')))).rejects.toMatchObject({ status: 404 })
    await expect(call(pageEvent('/admin', await asOwner('public')))).rejects.toMatchObject({ status: 404 })
  })

  it('writes nothing, apart from the way back, signing out, the language and the theme', async () => {
    await expect(call(pageEvent('/[[space=space]]/trips/[slug]', await asOwner('guest'), 'POST'))).rejects.toMatchObject({ status: 403 })

    for (const route of [
      '/view-as',
      '/logout',
      '/locale',
      '/theme',
    ]) {
      const { resolve } = await call(pageEvent(route, await asOwner('guest'), 'POST'))
      expect(resolve, route).toHaveBeenCalledOnce()
    }
  })

  it('hands the switch the real me, so I can get back', async () => {
    const event = pageEvent('/view-as', await asOwner('public'), 'POST')
    await call(event)

    expect(event.locals).toMatchObject({
      viewingAs: null,
      user: { role: 'owner' },
    })
  })

  it('ignores the cookie on anyone else, and anything it does not know', async () => {
    const [sam] = await db.insert(users).values({ email: 'sam@example.com' }).returning()
    const guest = pageEvent('/', {
      session: await createSession(db, sam.id),
      view_as: 'public',
    })
    await call(guest)
    expect(guest.locals).toMatchObject({
      viewingAs: null,
      user: { id: sam.id, role: 'guest' },
    })

    const odd = pageEvent('/', await asOwner('owner'))
    await call(odd)
    expect(odd.locals).toMatchObject({
      viewingAs: null,
      user: { role: 'owner' },
    })

    const nobody = pageEvent('/', { view_as: 'guest' })
    await call(nobody)
    expect(nobody.locals).toMatchObject({ viewingAs: null, user: null })
  })
})
