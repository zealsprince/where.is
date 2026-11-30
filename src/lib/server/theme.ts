import type { Cookies } from '@sveltejs/kit'
import type { Theme } from '#lib/theme.ts'
import { dev } from '$app/env'

export const THEME_COOKIE = 'theme'

const options = {
  path: '/',
  sameSite: 'lax',
  httpOnly: false,
  secure: !dev,
} as const

export function setThemeCookie(cookies: Cookies, theme: Theme) {
  cookies.set(THEME_COOKIE, theme, { ...options, maxAge: 365 * 24 * 60 * 60 })
}

// No cookie means the site follows whatever the reader's system is set to
export function clearThemeCookie(cookies: Cookies) {
  cookies.delete(THEME_COOKIE, options)
}
