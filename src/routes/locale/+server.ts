import type { RequestHandler } from './$types'
import { error, redirect } from '@sveltejs/kit'
import { eq } from 'drizzle-orm'
import { createT, isLocale } from '#lib/i18n/index.ts'
import { db } from '#lib/server/db/index.ts'
import { users } from '#lib/server/db/schema.ts'
import { setLocaleCookie } from '#lib/server/locale.ts'

export const POST: RequestHandler = async ({ request, cookies, locals, url }) => {
  const form = await request.formData()
  const locale = form.get('locale')
  if (!isLocale(locale))
    error(400, createT(locals.locale)('errors.invalidLocale'))

  setLocaleCookie(cookies, locale)
  if (locals.user)
    db.update(users).set({ locale }).where(eq(users.id, locals.user.id)).run()

  redirect(303, backTo(request.headers.get('referer'), url.origin))
}

function backTo(referer: string | null, origin: string) {
  if (!referer)
    return '/'
  try {
    const target = new URL(referer)
    // A path starting with two slashes would be read as another host
    return target.origin === origin && !target.pathname.startsWith('//')
      ? target.pathname + target.search
      : '/'
  }
  catch {
    return '/'
  }
}
