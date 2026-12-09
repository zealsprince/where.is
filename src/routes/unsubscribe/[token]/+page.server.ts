import type { Actions, PageServerLoad } from './$types'
import { error } from '@sveltejs/kit'
import { createT } from '#lib/i18n/index.ts'
import { db } from '#lib/server/db/index.ts'
import { unsubscribeAll, unsubscriber } from '#lib/server/subscriptions.ts'

// Opening the link only asks. Mail scanners follow every link in a message, so a GET that unsubscribed would do it for them
export const load: PageServerLoad = async ({ params, locals }) => {
  if (!await unsubscriber(db, params.token))
    error(404, createT(locals.locale)('errors.notFound'))
}

export const actions: Actions = {
  default: async ({ params, locals }) => {
    if (!await unsubscribeAll(db, params.token))
      error(404, createT(locals.locale)('errors.notFound'))

    return { done: true }
  },
}
