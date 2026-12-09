import type { RequestHandler } from './$types'
import { redirect } from '@sveltejs/kit'
import { clearSessionCookie, SESSION_COOKIE } from '#lib/server/auth/cookies.ts'
import { deleteSession } from '#lib/server/auth/sessions.ts'
import { db } from '#lib/server/db/index.ts'

export const POST: RequestHandler = async ({ cookies }) => {
  const token = cookies.get(SESSION_COOKIE)
  if (token)
    await deleteSession(db, token)
  clearSessionCookie(cookies)
  redirect(303, '/')
}
