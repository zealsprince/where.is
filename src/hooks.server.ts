import type { Handle, ServerInit } from '@sveltejs/kit/hooks'
import { OWNER_EMAIL } from '$app/env/private'
import { error } from '@sveltejs/kit'
import { clearSessionCookie, SESSION_COOKIE } from '#lib/server/auth/cookies.ts'
import { ensureOwner } from '#lib/server/auth/owner.ts'
import { deleteExpiredSessions, getSessionUser } from '#lib/server/auth/sessions.ts'
import { db } from '#lib/server/db/index.ts'
import { runMigrations } from '#lib/server/db/migrate.ts'
import { seed } from '#lib/server/db/seed.ts'

export const init: ServerInit = () => {
  runMigrations(db)
  seed(db)
  // src/env.ts lets it through empty while building, never at boot
  ensureOwner(db, OWNER_EMAIL!)
  deleteExpiredSessions(db)
}

export const handle: Handle = ({ event, resolve }) => {
  const token = event.cookies.get(SESSION_COOKIE)
  event.locals.user = token
    ? getSessionUser(db, token)
    : null
  if (token && !event.locals.user)
    clearSessionCookie(event.cookies)

  const { pathname } = event.url
  if ((pathname === '/admin' || pathname.startsWith('/admin/')) && event.locals.user?.role !== 'owner')
    error(404, 'Not Found')

  return resolve(event)
}
