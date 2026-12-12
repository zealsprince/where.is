import { describe, expect, it } from 'vitest'
import { load } from './+layout.server.ts'

type Event = Parameters<typeof load>[0]

// Only what the layout reads to decide whether the letter opens
function unread(opts: { role?: 'owner' | 'guest', readAt?: string | null, cookie?: boolean, viewingAs?: string | null }) {
  const user = opts.role
    ? {
        email: 'someone@example.test',
        name: null,
        role: opts.role,
        letterReadAt: opts.readAt ?? null,
      }
    : null

  const event = {
    locals: {
      user,
      locale: 'en',
      theme: 'light',
      viewingAs: opts.viewingAs ?? null,
    },
    cookies: {
      get: () => (opts.cookie ? '1' : undefined),
    },
  } as unknown as Event

  return (load(event) as { unread: boolean }).unread
}

describe('whether the letter opens by itself', () => {
  it('opens for a visitor until their browser has closed it', () => {
    expect(unread({})).toBe(true)
    expect(unread({ cookie: true })).toBe(false)
  })

  it('opens for a guest who has not read it, and never for the owner', () => {
    expect(unread({ role: 'guest' })).toBe(true)
    expect(unread({ role: 'guest', readAt: '2026-12-01T00:00:00.000Z' })).toBe(false)
    expect(unread({ role: 'owner' })).toBe(false)
  })

  it('stays shut after signing in on a browser that already closed it', () => {
    expect(unread({ role: 'guest', cookie: true })).toBe(false)
  })

  it('still opens in a preview as a guest, whatever my own browser has closed', () => {
    expect(unread({ role: 'guest', cookie: true, viewingAs: 'guest' })).toBe(true)
  })
})
