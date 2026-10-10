import type { Cookies } from '@sveltejs/kit'
import type { Locale } from '#lib/i18n/index.ts'
import { dev } from '$app/env'

export const LOCALE_COOKIE = 'locale'

export function setLocaleCookie(cookies: Cookies, locale: Locale) {
  cookies.set(LOCALE_COOKIE, locale, {
    path: '/',
    maxAge: 365 * 24 * 60 * 60,
    sameSite: 'lax',
    httpOnly: false,
    secure: !dev,
  })
}
