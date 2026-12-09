import type { Actions, PageServerLoad } from './$types'
import { listGuests, removeGuest, renameGuest } from '#lib/server/auth/guests.ts'
import { db } from '#lib/server/db/index.ts'
import { notFound } from '#lib/server/form.ts'

export const load: PageServerLoad = async () => {
  return {
    guests: await listGuests(db),
  }
}

export const actions: Actions = {
  rename: async ({ request, locals }) => {
    const form = await request.formData()
    const renamed = await renameGuest(db, Number(form.get('id')), String(form.get('name') ?? ''))
    if (!renamed)
      return notFound(locals.locale, `guest-${form.get('id')}`, 'errors.guestNotFound')

    return { scope: `guest-${renamed.id}`, saved: true }
  },
  remove: async ({ request, locals }) => {
    const form = await request.formData()
    const removed = await removeGuest(db, Number(form.get('id')))
    if (!removed)
      return notFound(locals.locale, `guest-${form.get('id')}`, 'errors.guestNotFound')

    return { removed: removed.name ?? removed.email }
  },
}
