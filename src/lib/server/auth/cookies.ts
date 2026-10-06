import type { Cookies } from '@sveltejs/kit'
import { dev } from '$app/env'
import { SESSION_DAYS } from './sessions.ts'

export const SESSION_COOKIE = 'session'

const options = {
  path: '/',
  httpOnly: true,
  secure: !dev,
  sameSite: 'lax',
} as const

export function setSessionCookie(cookies: Cookies, token: string) {
  cookies.set(SESSION_COOKIE, token, { ...options, maxAge: SESSION_DAYS * 24 * 60 * 60 })
}

export function clearSessionCookie(cookies: Cookies) {
  cookies.delete(SESSION_COOKIE, options)
}
