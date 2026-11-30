import type { Cookies } from '@sveltejs/kit'
import type { Theme } from '#lib/theme.ts'
import { dev } from '$app/env'
import { THEME_COOKIE, THEME_MAX_AGE } from '#lib/theme.ts'

const options = {
  path: '/',
  sameSite: 'lax',
  httpOnly: false,
  secure: !dev,
} as const

// Light is the site as it's meant to look and needs no cookie, so choosing it clears the one that says dark
export function setThemeCookie(cookies: Cookies, theme: Theme) {
  if (theme === 'dark')
    cookies.set(THEME_COOKIE, theme, { ...options, maxAge: THEME_MAX_AGE })
  else
    cookies.delete(THEME_COOKIE, options)
}
