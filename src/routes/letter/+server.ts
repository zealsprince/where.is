import type { RequestHandler } from './$types'
import { dev } from '$app/env'
import { redirect } from '@sveltejs/kit'
import { eq } from 'drizzle-orm'
import { LETTER_COOKIE, LETTER_MAX_AGE } from '#lib/letter.ts'
import { db } from '#lib/server/db/index.ts'
import { users } from '#lib/server/db/schema.ts'
import { isSiteOwner } from '#lib/server/policy.ts'
import { backTo } from '#lib/server/redirects.ts'

// The letter's been read. A guest's account keeps that, a visitor's browser keeps it in a cookie. With scripts the
// letter closes on the spot and only wants to hear it went through; without, the form posts and lands back where it was
export const POST: RequestHandler = async ({ request, cookies, locals, url }) => {
  const user = locals.user
  if (user && !isSiteOwner(user) && !locals.viewingAs) {
    await db.update(users).set({
      letterReadAt: new Date().toISOString(),
    }).where(eq(users.id, user.id))
  }

  cookies.set(LETTER_COOKIE, '1', {
    path: '/',
    sameSite: 'lax',
    httpOnly: true,
    secure: !dev,
    maxAge: LETTER_MAX_AGE,
  })

  if (request.headers.get('x-letter') === 'fetch')
    return new Response(null, { status: 204 })

  redirect(303, backTo(request.headers.get('referer'), url.origin))
}
