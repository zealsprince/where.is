import type { Cookies } from '@sveltejs/kit'
import type { User } from '../db/schema.ts'
import { dev } from '$app/env'

export const VIEW_AS_COOKIE = 'view_as'

// The two people I can stand in for: someone I've let in, and someone who hasn't signed in
export const VIEWS = ['guest', 'public'] as const

export type View = typeof VIEWS[number]

const options = {
  path: '/',
  httpOnly: true,
  secure: !dev,
  sameSite: 'lax',
} as const

export const isView = (value: unknown): value is View => VIEWS.includes(value as View)

// No max age, so it ends with the browser session and I can't forget I'm in disguise for long
export function setViewAs(cookies: Cookies, view: View) {
  cookies.set(VIEW_AS_COOKIE, view, options)
}

export function clearViewAs(cookies: Cookies) {
  cookies.delete(VIEW_AS_COOKIE, options)
}

// Who the pages should think is looking. The cookie only counts on the owner's own session, on anyone else's it's ignored
export function viewAs(user: User | null, cookie: string | undefined): { user: User | null, view: View | null } {
  if (user?.role !== 'owner' || !isView(cookie))
    return { user, view: null }

  return {
    // The same row with the role turned down, so everything that asks "may this reader see it" answers as for a guest
    user: cookie === 'guest'
      ? { ...user, role: 'guest' }
      : null,
    view: cookie,
  }
}
