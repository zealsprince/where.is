import type { Cookies, RequestEvent } from '@sveltejs/kit'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { issueLoginToken } from '#lib/server/auth/login.ts'
import { ensureOwner } from '#lib/server/auth/owner.ts'
import { getSessionUser } from '#lib/server/auth/sessions.ts'
import { db } from '#lib/server/db/index.ts'
import { loginTokens } from '#lib/server/db/schema.ts'
import { actions, load } from './+page.server.ts'

vi.mock('#lib/server/db/index.ts', async () => (await import('#lib/server/db/testing.ts')).testDbModule())
vi.mock('$app/env/private', () => ({
  OWNER_EMAIL: 'owner@example.com',
  ORIGIN: 'https://where.example',
}))

function visit(token?: string, next?: string) {
  const set = vi.fn<Cookies['set']>()
  const url = new URL('https://where.example/login/verify')
  if (token)
    url.searchParams.set('token', token)
  if (next)
    url.searchParams.set('next', next)

  const event = {
    url,
    cookies: { set },
    locals: { user: null, locale: 'en' },
  } as unknown as RequestEvent

  return { event, set }
}

async function open(token?: string) {
  return await load(visit(token).event as never) as { ready: boolean }
}

// Presses the button. A sign-in leaves by redirect, which Kit throws
async function press(token?: string, next?: string) {
  const { event, set } = visit(token, next)

  try {
    await actions.default(event as never)
    return { set }
  }
  catch (thrown) {
    return { set, redirect: thrown as { status: number, location: string } }
  }
}

beforeAll(async () => {
  await ensureOwner(db, 'owner@example.com')
})

describe('the sign-in link', () => {
  it('asks first, however often it is opened', async () => {
    const token = await issueLoginToken(db, 'owner@example.com')

    expect(await open(token)).toEqual({ ready: true })
    expect(await open(token)).toEqual({ ready: true })
    expect((await db.select().from(loginTokens)).every(({ usedAt }) => usedAt === null)).toBe(true)
  })

  it('signs in on the press, once', async () => {
    const token = await issueLoginToken(db, 'owner@example.com')

    const first = await press(token)
    expect(first.redirect).toMatchObject({ status: 303, location: '/' })
    expect((await getSessionUser(db, first.set.mock.calls[0][1]))?.email).toBe('owner@example.com')

    const second = await press(token)
    expect(second.redirect).toBeUndefined()
    expect(second.set).not.toHaveBeenCalled()
    expect(await open(token)).toEqual({ ready: false })
  })

  it('lands back on the page it was sent from, and only on this site', async () => {
    expect((await press(await issueLoginToken(db, 'owner@example.com'), '/trips/harz-2024')).redirect)
      .toMatchObject({ status: 303, location: '/trips/harz-2024' })
    expect((await press(await issueLoginToken(db, 'owner@example.com'), '//example.com/')).redirect)
      .toMatchObject({ status: 303, location: '/' })
  })

  it('has nothing to offer for a link that was never good', async () => {
    expect(await open()).toEqual({ ready: false })
    expect(await open('nonsense')).toEqual({ ready: false })
    expect(await open(await issueLoginToken(db, 'stranger@example.com'))).toEqual({ ready: false })
    expect((await press('nonsense')).set).not.toHaveBeenCalled()
  })

  it('stops offering once the link has expired', async () => {
    const token = await issueLoginToken(db, 'owner@example.com')
    await db.update(loginTokens).set({
      expiresAt: new Date(Date.now() - 1000).toISOString(),
    })

    expect(await open(token)).toEqual({ ready: false })
    expect((await press(token)).set).not.toHaveBeenCalled()
  })
})
