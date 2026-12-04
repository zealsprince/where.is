import type { Cookies, RequestEvent } from '@sveltejs/kit'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { issueLoginToken } from '#lib/server/auth/login.ts'
import { ensureOwner } from '#lib/server/auth/owner.ts'
import { getSessionUser } from '#lib/server/auth/sessions.ts'
import { db } from '#lib/server/db/index.ts'
import { runMigrations } from '#lib/server/db/migrate.ts'
import { loginTokens } from '#lib/server/db/schema.ts'
import { actions, load } from './+page.server.ts'

vi.mock('$app/env/private', () => ({
  DATABASE_PATH: ':memory:',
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

function open(token?: string) {
  return load(visit(token).event as never) as { ready: boolean }
}

// Presses the button. A sign-in leaves by redirect, which Kit throws
function press(token?: string, next?: string) {
  const { event, set } = visit(token, next)

  try {
    actions.default(event as never)
    return { set }
  }
  catch (thrown) {
    return { set, redirect: thrown as { status: number, location: string } }
  }
}

beforeAll(() => {
  runMigrations(db)
  ensureOwner(db, 'owner@example.com')
})

describe('the sign-in link', () => {
  it('asks first, however often it is opened', () => {
    const token = issueLoginToken(db, 'owner@example.com')

    expect(open(token)).toEqual({ ready: true })
    expect(open(token)).toEqual({ ready: true })
    expect(db.select().from(loginTokens).all().every(({ usedAt }) => usedAt === null)).toBe(true)
  })

  it('signs in on the press, once', () => {
    const token = issueLoginToken(db, 'owner@example.com')

    const first = press(token)
    expect(first.redirect).toMatchObject({ status: 303, location: '/' })
    expect(getSessionUser(db, first.set.mock.calls[0][1])?.email).toBe('owner@example.com')

    const second = press(token)
    expect(second.redirect).toBeUndefined()
    expect(second.set).not.toHaveBeenCalled()
    expect(open(token)).toEqual({ ready: false })
  })

  it('lands back on the page it was sent from, and only on this site', () => {
    expect(press(issueLoginToken(db, 'owner@example.com'), '/trips/harz-2024').redirect)
      .toMatchObject({ status: 303, location: '/trips/harz-2024' })
    expect(press(issueLoginToken(db, 'owner@example.com'), '//example.com/').redirect)
      .toMatchObject({ status: 303, location: '/' })
  })

  it('has nothing to offer for a link that was never good', () => {
    expect(open()).toEqual({ ready: false })
    expect(open('nonsense')).toEqual({ ready: false })
    expect(open(issueLoginToken(db, 'stranger@example.com'))).toEqual({ ready: false })
    expect(press('nonsense').set).not.toHaveBeenCalled()
  })

  it('stops offering once the link has expired', () => {
    const token = issueLoginToken(db, 'owner@example.com')
    db.update(loginTokens).set({
      expiresAt: new Date(Date.now() - 1000).toISOString(),
    }).run()

    expect(open(token)).toEqual({ ready: false })
    expect(press(token).set).not.toHaveBeenCalled()
  })
})
