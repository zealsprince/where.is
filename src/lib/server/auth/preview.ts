import type { Cookies } from '@sveltejs/kit'
import { dev } from '$app/env'
import { canViewAs } from '../policy.ts'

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
export function viewAs(user: App.Locals['user'], cookie: string | undefined): { user: App.Locals['user'], view: View | null } {
  if (!canViewAs(user) || !isView(cookie))
    return { user, view: null }

  return {
    // The same row turned into one of my guests: the role down, and standIn so the policy treats nothing as mine
    // while still counting me as the host. Without it my own private trips would still show
    user: cookie === 'guest'
      ? { ...user!, role: 'guest', standIn: true }
      : null,
    view: cookie,
  }
}
