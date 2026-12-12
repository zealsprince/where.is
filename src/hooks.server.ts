import type { Handle, ServerInit } from '@sveltejs/kit/hooks'
import process from 'node:process'
import { building, dev } from '$app/env'
import { OWNER_EMAIL, SPACE_STORAGE_LIMIT, SPACES } from '$app/env/private'
import { error, json } from '@sveltejs/kit'
import { createT, isLocale } from '#lib/i18n/index.ts'
import { pickLocale } from '#lib/i18n/negotiate.ts'
import { POSTCARDS } from '#lib/postcards.ts'
import { resolveApiKey } from '#lib/server/auth/apikeys.ts'
import { clearSessionCookie, SESSION_COOKIE } from '#lib/server/auth/cookies.ts'
import { ensureOwner } from '#lib/server/auth/owner.ts'
import { VIEW_AS_COOKIE, viewAs } from '#lib/server/auth/preview.ts'
import { deleteExpiredSessions, getSessionUser } from '#lib/server/auth/sessions.ts'
import { capBody } from '#lib/server/body.ts'
import { db } from '#lib/server/db/index.ts'
import { runMigrations } from '#lib/server/db/migrate.ts'
import { seed } from '#lib/server/db/seed.ts'
import { LOCALE_COOKIE } from '#lib/server/locale.ts'
import { startTicker } from '#lib/server/notifications.ts'
import { weighPhotos } from '#lib/server/photos.ts'
import { canUseAdmin, DEFAULT_STORAGE_LIMIT, setSpacesMode, setStorageAllowance, takesLargeBodies } from '#lib/server/policy.ts'
import { storage } from '#lib/server/storage/index.ts'
import { THEME_COOKIE } from '#lib/theme.ts'

// A bare startsWith('/api') would also catch a route like /apiary
const API_ROUTE = /^\/api(?:\/|$)/

// A trip's own admin page opens to its co-owners too, who may have no admin of their own. It asks the trip and 404s
// for anyone who doesn't run it. Every other admin page stays shut to them
const TRIP_DESK = '/admin/trips/[id]'

// What still works while I'm looking as someone else: getting back, signing out and switching language or theme
const PREVIEW_WRITES = new Set([
  '/view-as',
  '/logout',
  '/locale',
  '/theme',
])

export const init: ServerInit = async () => {
  setSpacesMode(SPACES ?? 'off')
  setStorageAllowance(SPACE_STORAGE_LIMIT ?? DEFAULT_STORAGE_LIMIT)
  await runMigrations(db)

  // src/env.ts lets it through empty while building, never at boot. The owner comes first, the demo trip is theirs
  const owner = await ensureOwner(db, OWNER_EMAIL!)

  // The demo trip is for local development only, production holds real trips
  if (dev)
    await seed(db, owner.id)
  await deleteExpiredSessions(db)
  if (!building && !process.env.VITEST && POSTCARDS)
    startTicker(db)

  // Not awaited: the listing is a network call, and a boot shouldn't wait on storage or fail with it
  if (!building && !process.env.VITEST) {
    weighPhotos(db, storage)
      .then(({ weighed, missing }) => (weighed || missing) && console.warn(`photos weighed: ${weighed}, with a copy missing: ${missing}`))
      .catch(error => console.error('weighing photos failed', error))
  }
}

export const handle: Handle = async ({ event, resolve }) => {
  // The API takes a bearer key and never the session cookie, so another site can't ride a signed-in browser into it
  if (API_ROUTE.test(event.route.id ?? '')) {
    const key = event.request.headers.get('authorization')?.match(/^Bearer (\S+)$/i)?.[1]
    const user = key
      ? await resolveApiKey(db, key)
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
    event.locals.theme = 'light'
    return resolve(event)
  }

  const token = event.cookies.get(SESSION_COOKIE)
  event.locals.user = token
    ? await getSessionUser(db, token)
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

  // Light is the site as it's meant to look, whatever the reader's system is set to. Dark is for whoever asks
  const theme = event.cookies.get(THEME_COOKIE) === 'dark'
    ? 'dark'
    : 'light'
  event.locals.theme = theme

  // Matched on the route id, since the raw pathname can be percent-encoded past a string check
  if (event.route.id?.startsWith('/admin') && event.route.id !== TRIP_DESK && !canUseAdmin(event.locals.user))
    error(404, createT(locale)('errors.notFound'))

  // The stand-in guest is my own row, so a follow made in disguise would be mine. Looking changes nothing
  const reading = event.request.method === 'GET' || event.request.method === 'HEAD'
  if (event.locals.viewingAs && !reading && !PREVIEW_WRITES.has(event.route.id ?? ''))
    error(403, createT(locale)('errors.previewOnly'))

  // Photo uploads are why the site takes large bodies at all: in admin, on a trip page, my passport photo. Everyone
  // the policy doesn't trust with them gets the small limit. A trip's upload names its trip, so an editor or co-owner
  // of that one trip can be let through for that one form
  const uploading = event.url.searchParams.has('/addPhotos')
  const upload = uploading && event.route.id === '/[[space=space]]/trips/[slug]' && event.params.slug
    ? { space: event.params.space, tripSlug: event.params.slug }
    : uploading && event.route.id === TRIP_DESK && event.params.id
      ? {
          tripId: Number(event.params.id),
        }
      : undefined
  const capped = !reading && !await takesLargeBodies(db, event.locals.user, upload)
    ? {
        ...event,
        request: capBody(event.request),
      }
    : event

  const response = await resolve(capped, {
    transformPageChunk: ({ html }) => html.replace('%lang%', locale).replace('%theme%', theme),
  })

  // No page of mine belongs inside someone else's frame, where a click on it could be steered
  response.headers.set('x-frame-options', 'DENY')
  response.headers.set('x-content-type-options', 'nosniff')
  return response
}
