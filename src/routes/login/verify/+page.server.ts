import type { PageServerLoad } from './$types'
import { redirect } from '@sveltejs/kit'
import { eq } from 'drizzle-orm'
import { setSessionCookie } from '#lib/server/auth/cookies.ts'
import { consumeLoginToken } from '#lib/server/auth/login.ts'
import { createSession } from '#lib/server/auth/sessions.ts'
import { db } from '#lib/server/db/index.ts'
import { users } from '#lib/server/db/schema.ts'

export const load: PageServerLoad = ({ url, cookies, locals }) => {
  const token = url.searchParams.get('token')
  const user = token
    ? consumeLoginToken(db, token)
    : null
  if (user) {
    if (!user.locale)
      db.update(users).set({ locale: locals.locale }).where(eq(users.id, user.id)).run()
    setSessionCookie(cookies, createSession(db, user.id))
    redirect(303, '/')
  }
}
