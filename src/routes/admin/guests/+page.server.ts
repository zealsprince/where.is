import type { Actions, PageServerLoad } from './$types'
import { admin } from '#lib/server/auth/guard.ts'
import { listGuests, removeGuest, renameGuest } from '#lib/server/auth/guests.ts'
import { db } from '#lib/server/db/index.ts'
import { notFound } from '#lib/server/form.ts'

export const load: PageServerLoad = async ({ locals }) => {
  return {
    guests: await listGuests(db, admin(locals)),
  }
}

export const actions: Actions = {
  rename: async ({ request, locals }) => {
    const form = await request.formData()
    const renamed = await renameGuest(db, admin(locals), Number(form.get('id')), String(form.get('name') ?? ''))
    if (!renamed)
      return notFound(locals.locale, `guest-${form.get('id')}`, 'errors.guestNotFound')

    return { scope: `guest-${renamed.id}`, saved: true }
  },
  remove: async ({ request, locals }) => {
    const form = await request.formData()
    const removed = await removeGuest(db, admin(locals), Number(form.get('id')))
    if (!removed)
      return notFound(locals.locale, `guest-${form.get('id')}`, 'errors.guestNotFound')

    return { removed: removed.name ?? removed.email }
  },
}
