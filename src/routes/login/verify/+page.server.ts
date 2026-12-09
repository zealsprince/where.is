import type { Actions, PageServerLoad } from './$types'
import { redirect } from '@sveltejs/kit'
import { eq } from 'drizzle-orm'
import { safeNext } from '#lib/next.ts'
import { setSessionCookie } from '#lib/server/auth/cookies.ts'
import { consumeLoginToken, loginTokenWorks } from '#lib/server/auth/login.ts'
import { createSession } from '#lib/server/auth/sessions.ts'
import { db } from '#lib/server/db/index.ts'
import { users } from '#lib/server/db/schema.ts'

// Opening the link only asks. Mail scanners follow every link in a message, so a GET that signed in would spend the
// link before its reader got to it, and leave the scanner holding their session
export const load: PageServerLoad = async ({ url }) => {
  const token = url.searchParams.get('token')

  return {
    ready: Boolean(token && await loginTokenWorks(db, token)),
  }
}

export const actions: Actions = {
  default: async ({ url, cookies, locals }) => {
    const token = url.searchParams.get('token')
    const user = token
      ? await consumeLoginToken(db, token)
      : null

    // Spent or expired between the page and the press. The load that follows says so
    if (!user)
      return

    if (!user.locale)
      await db.update(users).set({ locale: locals.locale }).where(eq(users.id, user.id))

    setSessionCookie(cookies, await createSession(db, user.id))
    redirect(303, safeNext(url.searchParams.get('next')) ?? '/')
  },
}
