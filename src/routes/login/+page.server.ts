import type { Actions } from './$types'
import { fail } from '@sveltejs/kit'
import { eq } from 'drizzle-orm'
import { createT } from '#lib/i18n/index.ts'
import { isEmail, normalizeEmail } from '#lib/server/auth/login.ts'
import { upsertAccessRequest } from '#lib/server/auth/requests.ts'
import { db } from '#lib/server/db/index.ts'
import { users } from '#lib/server/db/schema.ts'
import { sendLoginLink } from '#lib/server/email.ts'
import { allowSubmission } from '#lib/server/ratelimit.ts'

export const actions: Actions = {
  default: async ({ request, url, locals, getClientAddress }) => {
    const t = createT(locals.locale)
    const form = await request.formData()
    const email = normalizeEmail(String(form.get('email') ?? ''))
    const message = String(form.get('message') ?? '').trim() || null

    if (!isEmail(email)) {
      return fail(400, {
        email,
        message,
        error: t('errors.invalidEmail'),
      })
    }
    if (!allowSubmission(getClientAddress(), email)) {
      return fail(429, {
        email,
        message,
        error: t('errors.tooManyTries'),
      })
    }

    const user = db.select({ id: users.id }).from(users).where(eq(users.email, email)).get()
    if (user) {
      // Not awaited, so the response takes the same time either way
      void sendLoginLink(db, email, url.origin, locals.locale)
    }
    else {
      upsertAccessRequest(db, email, message)
    }

    return { sent: true }
  },
}
