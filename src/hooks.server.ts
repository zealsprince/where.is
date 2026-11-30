import type { Handle, ServerInit } from '@sveltejs/kit/hooks'
import process from 'node:process'
import { building, dev } from '$app/env'
import { OWNER_EMAIL } from '$app/env/private'
import { error, json } from '@sveltejs/kit'
import { createT, isLocale } from '#lib/i18n/index.ts'
import { pickLocale } from '#lib/i18n/negotiate.ts'
import { resolveApiKey } from '#lib/server/auth/apikeys.ts'
import { clearSessionCookie, SESSION_COOKIE } from '#lib/server/auth/cookies.ts'
import { ensureOwner } from '#lib/server/auth/owner.ts'
import { VIEW_AS_COOKIE, viewAs } from '#lib/server/auth/preview.ts'
import { deleteExpiredSessions, getSessionUser } from '#lib/server/auth/sessions.ts'
import { db } from '#lib/server/db/index.ts'
import { runMigrations } from '#lib/server/db/migrate.ts'
import { seed } from '#lib/server/db/seed.ts'
import { LOCALE_COOKIE } from '#lib/server/locale.ts'
import { startTicker } from '#lib/server/notifications.ts'
import { THEME_COOKIE } from '#lib/server/theme.ts'
import { isTheme } from '#lib/theme.ts'

// A bare startsWith('/api') would also catch a route like /apiary
const API_ROUTE = /^\/api(?:\/|$)/

// What still works while I'm looking as someone else: getting back, signing out and switching language or theme
const PREVIEW_WRITES = new Set([
  '/view-as',
  '/logout',
  '/locale',
  '/theme',
])

export const init: ServerInit = () => {
  runMigrations(db)

  // The demo trip is for local development only, production holds real trips
  if (dev)
    seed(db)
  // src/env.ts lets it through empty while building, never at boot
  ensureOwner(db, OWNER_EMAIL!)
  deleteExpiredSessions(db)
  if (!building && !process.env.VITEST)
    startTicker(db)
}

export const handle: Handle = ({ event, resolve }) => {
  // The API takes a bearer key and never the session cookie, so another site can't ride a signed-in browser into it
  if (API_ROUTE.test(event.route.id ?? '')) {
    const key = event.request.headers.get('authorization')?.match(/^Bearer (\S+)$/i)?.[1]
    const user = key
      ? resolveApiKey(db, key)
      : null
    if (!user) {
      return json({ error: 'unauthorized' }, {
        status: 401,
        headers: { 'WWW-Authenticate': 'Bearer' },
      })
    }

    event.locals.user = user
    event.locals.locale = 'en'
    event.locals.viewingAs = null
    event.locals.theme = null
    return resolve(event)
  }

  const token = event.cookies.get(SESSION_COOKIE)
  event.locals.user = token
    ? getSessionUser(db, token)
    : null
  if (token && !event.locals.user)
    clearSessionCookie(event.cookies)

  // The switch itself has to see the real me, or I could never get back
  const preview = event.route.id === '/view-as'
    ? { user: event.locals.user, view: null }
    : viewAs(event.locals.user, event.cookies.get(VIEW_AS_COOKIE))
  event.locals.user = preview.user
  event.locals.viewingAs = preview.view

  const cookieLocale = event.cookies.get(LOCALE_COOKIE)
  const locale = isLocale(cookieLocale)
    ? cookieLocale
    : event.locals.user?.locale ?? pickLocale(event.request.headers.get('accept-language'))
  event.locals.locale = locale

  const cookieTheme = event.cookies.get(THEME_COOKIE)
  const theme = isTheme(cookieTheme)
    ? cookieTheme
    : null
  event.locals.theme = theme

  // Matched on the route id, since the raw pathname can be percent-encoded past a string check
  if (event.route.id?.startsWith('/admin') && event.locals.user?.role !== 'owner')
    error(404, createT(locale)('errors.notFound'))

  // The stand-in guest is my own row, so a follow made in disguise would be mine. Looking changes nothing
  const reading = event.request.method === 'GET' || event.request.method === 'HEAD'
  if (event.locals.viewingAs && !reading && !PREVIEW_WRITES.has(event.route.id ?? ''))
    error(403, createT(locale)('errors.previewOnly'))

  return resolve(event, {
    // An empty data-theme matches neither theme's selector, which leaves the choice to the system
    transformPageChunk: ({ html }) => html.replace('%lang%', locale).replace('%theme%', theme ?? ''),
  })
}
