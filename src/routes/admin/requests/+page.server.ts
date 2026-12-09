import type { Actions, PageServerLoad } from './$types'
import { fail } from '@sveltejs/kit'
import { desc } from 'drizzle-orm'
import { createT, DEFAULT_LOCALE } from '#lib/i18n/index.ts'
import { admin } from '#lib/server/auth/guard.ts'
import { approveRequest, denyRequest, forgetRequest } from '#lib/server/auth/requests.ts'
import { db } from '#lib/server/db/index.ts'
import { accessRequests } from '#lib/server/db/schema.ts'
import { sendLoginLink } from '#lib/server/email.ts'
import { requestsEditableBy } from '#lib/server/policy.ts'
import { spacePathFor } from '#lib/server/spaces.ts'

export const load: PageServerLoad = async ({ locals }) => {
  const all = await db.select().from(accessRequests).where(requestsEditableBy(admin(locals))).orderBy(desc(accessRequests.createdAt))
  return {
    pending: all.filter(request => request.status === 'pending'),
    approved: all.filter(request => request.status === 'approved'),
    denied: all.filter(request => request.status === 'denied'),
    now: new Date().toISOString(),
  }
}

export const actions: Actions = {
  approve: async ({ request, locals }) => {
    const t = createT(locals.locale)
    const form = await request.formData()
    const actor = admin(locals)
    const user = await approveRequest(db, actor, Number(form.get('id')))
    if (!user) {
      return fail(404, {
        error: t('errors.requestNotFound'),
      })
    }

    // The link lands them in the space that let them in
    const { error } = await sendLoginLink(db, user.email, user.locale ?? DEFAULT_LOCALE, true, await spacePathFor(db, actor.id))
    if (error) {
      return fail(502, {
        error: t('errors.emailFailed', { email: user.email, error: error.message }),
      })
    }
    return { approved: user.email }
  },
  deny: async ({ request, locals }) => {
    const form = await request.formData()
    await denyRequest(db, admin(locals), Number(form.get('id')))
  },
  forget: async ({ request, locals }) => {
    const form = await request.formData()
    await forgetRequest(db, admin(locals), Number(form.get('id')))
  },
}
