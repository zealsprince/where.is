import type { Actions, PageServerLoad } from './$types'
import { fail } from '@sveltejs/kit'
import { desc } from 'drizzle-orm'
import { approveRequest, denyRequest } from '#lib/server/auth/requests.ts'
import { db } from '#lib/server/db/index.ts'
import { accessRequests } from '#lib/server/db/schema.ts'
import { sendLoginLink } from '#lib/server/email.ts'

export const load: PageServerLoad = () => {
  const all = db.select().from(accessRequests).orderBy(desc(accessRequests.createdAt)).all()
  return {
    pending: all.filter(request => request.status === 'pending'),
    approved: all.filter(request => request.status === 'approved'),
    denied: all.filter(request => request.status === 'denied'),
  }
}

export const actions: Actions = {
  approve: async ({ request, url }) => {
    const form = await request.formData()
    const user = approveRequest(db, Number(form.get('id')))
    if (!user)
      return fail(404, { error: 'I couldn\'t find that request.' })

    const { error } = await sendLoginLink(db, user.email, url.origin, true)
    if (error)
      return fail(502, { error: `Approved ${user.email}, but the email didn't send: ${error.message}` })
    return { approved: user.email }
  },
  deny: async ({ request }) => {
    const form = await request.formData()
    denyRequest(db, Number(form.get('id')))
  },
}
