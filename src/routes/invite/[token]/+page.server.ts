import type { Actions, PageServerLoad } from './$types'
import { error, fail } from '@sveltejs/kit'
import { getInvite, redeemInvite } from '#lib/server/auth/invites.ts'
import { isEmail, normalizeEmail } from '#lib/server/auth/login.ts'
import { db } from '#lib/server/db/index.ts'
import { sendLoginLink } from '#lib/server/email.ts'
import { allowSubmission } from '#lib/server/ratelimit.ts'

export const load: PageServerLoad = ({ params, request }) => {
  // After a successful redeem the invite's used, so the load that follows the action has to let it through
  if (request.method !== 'POST' && !getInvite(db, params.token))
    error(404, 'Not Found')
}

export const actions: Actions = {
  default: async ({ params, request, url, getClientAddress }) => {
    if (!getInvite(db, params.token))
      error(404, 'Not Found')

    const form = await request.formData()
    const email = normalizeEmail(String(form.get('email') ?? ''))

    if (!isEmail(email))
      return fail(400, { email, error: 'That doesn\'t look like an email address.' })
    if (!allowSubmission(getClientAddress(), email))
      return fail(429, { email, error: 'That\'s a lot of tries. Give it a few minutes.' })

    if (!redeemInvite(db, params.token, email))
      error(404, 'Not Found')

    await sendLoginLink(db, email, url.origin, true)
    return { sent: true }
  },
}
