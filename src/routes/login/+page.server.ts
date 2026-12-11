import type { Actions, PageServerLoad } from './$types'
import { fail } from '@sveltejs/kit'
import { eq } from 'drizzle-orm'
import { createT } from '#lib/i18n/index.ts'
import { safeNext } from '#lib/next.ts'
import { isEmail, normalizeEmail } from '#lib/server/auth/login.ts'
import { upsertAccessRequest } from '#lib/server/auth/requests.ts'
import { db } from '#lib/server/db/index.ts'
import { users } from '#lib/server/db/schema.ts'
import { sendLoginLink, sendRequestNotice, sendSignUpLink } from '#lib/server/email.ts'
import { canAskToBeGuest, signUpsOpen } from '#lib/server/policy.ts'
import { allowSubmission } from '#lib/server/ratelimit.ts'
import { spaceOfPath } from '#lib/server/spaces.ts'

// A few lines to say who's asking. The form holds people to it, and a script that doesn't use the form gets cut off here
const MAX_MESSAGE = 1000

export const load: PageServerLoad = async ({ locals, url }) => {
  const signUps = await signUpsOpen(db)

  return {
    // Says what a link to an address with no account does
    signUps,
    // Signed in and asking to be let in, the request goes in under this address
    askingAs: signUps && locals.user && !locals.user.standIn && url.searchParams.has('request')
      ? locals.user.email
      : null,
  }
}

export const actions: Actions = {
  default: async ({ request, url, locals, getClientAddress }) => {
    const t = createT(locals.locale)
    const form = await request.formData()
    const email = normalizeEmail(String(form.get('email') ?? ''))
    const message = String(form.get('message') ?? '').trim().slice(0, MAX_MESSAGE) || null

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

    // A knock on this door is a knock on mine, or on the traveller's whose space they came from
    const next = safeNext(url.searchParams.get('next'))
    const owner = (await spaceOfPath(db, next))?.owner

    // Someone signed in asking to be let in has nothing to prove: the request goes in under the address they signed in
    // with, whatever was typed. Only with sign-ups open, which is what leaves people signed in and nobody's guest
    const requesting = url.searchParams.has('request')
    const signUps = await signUpsOpen(db)
    if (locals.user && requesting && signUps) {
      if (owner && await canAskToBeGuest(db, locals.user, owner.id) && await upsertAccessRequest(db, owner.id, locals.user.email, message))
        void await sendRequestNotice(db, owner.id, locals.user.email, message)

      return { sent: true, asked: true }
    }

    const [user] = await db.select({ id: users.id }).from(users).where(eq(users.email, email))
    if (user) {
      // Not awaited, so the response takes the same time either way
      void await sendLoginLink(db, email, locals.locale, false, next)
    }
    else if (signUps) {
      // With sign-ups open an address with no account gets a link too, and the account is made only when it's used.
      // Coming from someone's space doesn't make them its guest. Only the request form asks for that
      void await sendSignUpLink(db, email, locals.locale, next)
    }

    if (!user && (requesting || !signUps) && owner && await upsertAccessRequest(db, owner.id, email, message)) {
      // Not awaited either. Only a first knock reaches my inbox, asking again just brings the request up to date
      void await sendRequestNotice(db, owner.id, email, message)
    }

    return { sent: true }
  },
}
