import type { Actions, PageServerLoad } from './$types'
import { error, fail } from '@sveltejs/kit'
import { createT } from '#lib/i18n/index.ts'
import { getInvite, redeemInvite } from '#lib/server/auth/invites.ts'
import { isEmail, normalizeEmail } from '#lib/server/auth/login.ts'
import { db } from '#lib/server/db/index.ts'
import { sendLoginLink } from '#lib/server/email.ts'
import { allowSubmission } from '#lib/server/ratelimit.ts'

export const load: PageServerLoad = ({ params, request, locals }) => {
  // After a successful redeem the invite's used, so the load that follows the action has to let it through
  if (request.method !== 'POST' && !getInvite(db, params.token))
    error(404, createT(locals.locale)('errors.notFound'))
}

export const actions: Actions = {
  default: async ({ params, request, url, locals, getClientAddress }) => {
    const t = createT(locals.locale)
    if (!getInvite(db, params.token))
      error(404, t('errors.notFound'))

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

    if (!redeemInvite(db, params.token, email))
      error(404, t('errors.notFound'))

    await sendLoginLink(db, email, url.origin, locals.locale, true)
    return { sent: true }
  },
}
