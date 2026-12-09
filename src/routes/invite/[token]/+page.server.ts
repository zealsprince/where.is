import type { Actions, PageServerLoad } from './$types'
import { resolve } from '$app/paths'
import { error, fail, redirect } from '@sveltejs/kit'
import { eq } from 'drizzle-orm'
import { createT } from '#lib/i18n/index.ts'
import { setSessionCookie } from '#lib/server/auth/cookies.ts'
import { getInvite, redeemInvite } from '#lib/server/auth/invites.ts'
import { isEmail, normalizeEmail } from '#lib/server/auth/login.ts'
import { createSession } from '#lib/server/auth/sessions.ts'
import { db } from '#lib/server/db/index.ts'
import { users } from '#lib/server/db/schema.ts'
import { sendLoginLink } from '#lib/server/email.ts'
import { allowSubmission } from '#lib/server/ratelimit.ts'
import { spaceParamFor, spacePathFor } from '#lib/server/spaces.ts'

export const load: PageServerLoad = async ({ params, request, locals }) => {
  const invite = await getInvite(db, params.token)

  // After a successful redeem the invite's used, so the load that follows the action has to let it through
  if (request.method !== 'POST' && !invite)
    error(404, createT(locals.locale)('errors.notFound'))

  return {
    // One I sent to an address myself. Whose it is stays off the page, the link is all a stranger would need
    addressed: Boolean(invite?.email),
  }
}

export const actions: Actions = {
  default: async ({ params, request, locals, cookies, getClientAddress }) => {
    const t = createT(locals.locale)
    const invite = await getInvite(db, params.token)
    if (!invite)
      error(404, t('errors.notFound'))

    // The link came out of their own inbox, which is all a sign-in link proves too, so there's no second email to
    // wait for. It takes this press and not the visit, because mail scanners follow every link in a message
    if (invite.email) {
      const guest = await redeemInvite(db, params.token, invite.email)
      if (!guest)
        error(404, t('errors.notFound'))

      if (!guest.locale)
        await db.update(users).set({ locale: locals.locale }).where(eq(users.id, guest.id))

      // In through the door of whoever sent it
      setSessionCookie(cookies, await createSession(db, guest.id))
      redirect(303, resolve('/[[space=space]]', { space: await spaceParamFor(db, invite.createdBy) }))
    }

    const form = await request.formData()
    const email = normalizeEmail(String(form.get('email') ?? ''))

    if (!isEmail(email)) {
      return fail(400, {
        email,
        error: t('errors.invalidEmail'),
      })
    }
    if (!allowSubmission(getClientAddress(), email)) {
      return fail(429, {
        email,
        error: t('errors.tooManyTries'),
      })
    }

    if (!await redeemInvite(db, params.token, email))
      error(404, t('errors.notFound'))

    await sendLoginLink(db, email, locals.locale, true, await spacePathFor(db, invite.createdBy))
    return { sent: true }
  },
}
