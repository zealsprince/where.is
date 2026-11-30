import type { Actions, PageServerLoad } from './$types'
import { fail } from '@sveltejs/kit'
import { createT } from '#lib/i18n/index.ts'
import { listGuests, removeGuest, renameGuest } from '#lib/server/auth/guests.ts'
import { db } from '#lib/server/db/index.ts'

export const load: PageServerLoad = () => {
  return {
    guests: listGuests(db),
  }
}

function notFound(locale: App.Locals['locale'], id: FormDataEntryValue | null) {
  return fail(404, {
    scope: `guest-${id}`,
    error: createT(locale)('errors.guestNotFound'),
  })
}

export const actions: Actions = {
  rename: async ({ request, locals }) => {
    const form = await request.formData()
    const renamed = renameGuest(db, Number(form.get('id')), String(form.get('name') ?? ''))
    if (!renamed)
      return notFound(locals.locale, form.get('id'))

    return { scope: `guest-${renamed.id}`, saved: true }
  },
  remove: async ({ request, locals }) => {
    const form = await request.formData()
    const removed = removeGuest(db, Number(form.get('id')))
    if (!removed)
      return notFound(locals.locale, form.get('id'))

    return { removed: removed.name ?? removed.email }
  },
}
