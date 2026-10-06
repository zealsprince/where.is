import type { PageServerLoad } from './$types'
import { redirect } from '@sveltejs/kit'
import { setSessionCookie } from '#lib/server/auth/cookies.ts'
import { consumeLoginToken } from '#lib/server/auth/login.ts'
import { createSession } from '#lib/server/auth/sessions.ts'
import { db } from '#lib/server/db/index.ts'

export const load: PageServerLoad = ({ url, cookies }) => {
  const token = url.searchParams.get('token')
  const user = token
    ? consumeLoginToken(db, token)
    : null
  if (user) {
    setSessionCookie(cookies, createSession(db, user.id))
    redirect(303, '/')
  }
}
