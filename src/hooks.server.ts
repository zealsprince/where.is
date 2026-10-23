import type { Handle, ServerInit } from '@sveltejs/kit/hooks'
import process from 'node:process'
import { building } from '$app/env'
import { OWNER_EMAIL } from '$app/env/private'
import { error } from '@sveltejs/kit'
import { createT, isLocale } from '#lib/i18n/index.ts'
import { pickLocale } from '#lib/i18n/negotiate.ts'
import { clearSessionCookie, SESSION_COOKIE } from '#lib/server/auth/cookies.ts'
import { ensureOwner } from '#lib/server/auth/owner.ts'
import { deleteExpiredSessions, getSessionUser } from '#lib/server/auth/sessions.ts'
import { db } from '#lib/server/db/index.ts'
import { runMigrations } from '#lib/server/db/migrate.ts'
import { seed } from '#lib/server/db/seed.ts'
import { LOCALE_COOKIE } from '#lib/server/locale.ts'
import { startTicker } from '#lib/server/notifications.ts'

export const init: ServerInit = () => {
  runMigrations(db)
  seed(db)
  // src/env.ts lets it through empty while building, never at boot
  ensureOwner(db, OWNER_EMAIL!)
  deleteExpiredSessions(db)
  if (!building && !process.env.VITEST)
    startTicker(db)
}

export const handle: Handle = ({ event, resolve }) => {
  const token = event.cookies.get(SESSION_COOKIE)
  event.locals.user = token
    ? getSessionUser(db, token)
    : null
  if (token && !event.locals.user)
    clearSessionCookie(event.cookies)

  const cookieLocale = event.cookies.get(LOCALE_COOKIE)
  const locale = isLocale(cookieLocale)
    ? cookieLocale
    : event.locals.user?.locale ?? pickLocale(event.request.headers.get('accept-language'))
  event.locals.locale = locale

  // Matched on the route id, since the raw pathname can be percent-encoded past a string check
  if (event.route.id?.startsWith('/admin') && event.locals.user?.role !== 'owner')
    error(404, createT(locale)('errors.notFound'))

  return resolve(event, {
    transformPageChunk: ({ html }) => html.replace('%lang%', locale),
  })
}
