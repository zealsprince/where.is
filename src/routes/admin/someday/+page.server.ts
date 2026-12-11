import type { Locale } from '#lib/i18n/index.ts'
import type { PlanTarget } from '#lib/server/commands.ts'
import type { Actions, PageServerLoad } from './$types'
import { fail } from '@sveltejs/kit'
import { desc } from 'drizzle-orm'
import { createT } from '#lib/i18n/index.ts'
import { admin } from '#lib/server/auth/guard.ts'
import { createDestinationCommand, planDestinationCommand, updateDestinationCommand } from '#lib/server/commands.ts'
import { db } from '#lib/server/db/index.ts'
import { trips } from '#lib/server/db/schema.ts'
import { deleteDestination, listDestinations } from '#lib/server/destinations.ts'
import { attempt, fields, notFound } from '#lib/server/form.ts'
import { spaceVisibilityOf, tripsOwnedBy } from '#lib/server/policy.ts'
import { acceptSuggestion, declineSuggestion, findSuggestion, listSuggestions } from '#lib/server/suggestions.ts'

const DESTINATION_FIELDS = [
  'name',
  'country',
  'lat',
  'lng',
  'note',
  'visibility',
] as const

const ACCEPT_FIELDS = [
  'name',
  'country',
  'visibility',
] as const

const PLAN_FIELDS = [
  'tripId',
  'startDate',
  'endDate',
  'visibility',
] as const

export const load: PageServerLoad = async ({ locals }) => {
  const user = admin(locals)

  return {
    destinations: await listDestinations(db, user),
    suggestions: await listSuggestions(db, user),
    trips: await db.select({ id: trips.id, title: trips.title }).from(trips).where(tripsOwnedBy(user)).orderBy(desc(trips.startDate)),
    // The widest any place on the list may show, from my space's settings
    ceiling: (await spaceVisibilityOf(db, user.id)).someday,
  }
}

function noSuggestion(locale: Locale, scope: string) {
  return fail(404, {
    scope,
    error: createT(locale)('errors.suggestionNotFound'),
  })
}

export const actions: Actions = {
  accept: async ({ request, locals }) => {
    const user = admin(locals)
    const form = await request.formData()
    const id = Number(form.get('id'))
    const scope = `suggestion-${id}`

    // Checked before the place is made, so one answered in another tab doesn't leave a stray place behind
    if ((await findSuggestion(db, user, id))?.status !== 'pending')
      return noSuggestion(locals.locale, scope)

    const values = fields(form, ACCEPT_FIELDS)
    const created = await attempt(locals.locale, scope, values, () => createDestinationCommand(db, user, values))
    if (!created.ok)
      return created.failure

    await acceptSuggestion(db, user, id, created.result.destination.id)
    return { scope: 'suggestions', accepted: true }
  },
  decline: async ({ request, locals }) => {
    const id = Number((await request.formData()).get('id'))
    if (!await declineSuggestion(db, admin(locals), id))
      return noSuggestion(locals.locale, `suggestion-${id}`)
  },
  create: async ({ request, locals }) => {
    const values = fields(await request.formData(), DESTINATION_FIELDS)
    const created = await attempt(locals.locale, 'newDestination', values, () => createDestinationCommand(db, admin(locals), values))
    if (!created.ok)
      return created.failure

    return { scope: 'newDestination', saved: true, geocodeFailed: created.result.geocodeFailed }
  },
  update: async ({ request, locals }) => {
    const form = await request.formData()
    const scope = `destination-${form.get('id')}`
    const values = fields(form, DESTINATION_FIELDS)
    const updated = await attempt(locals.locale, scope, values, () => updateDestinationCommand(db, admin(locals), Number(form.get('id')), values))
    if (!updated.ok)
      return updated.failure

    return updated.result.destination
      ? { scope, saved: true, geocodeFailed: updated.result.geocodeFailed }
      : notFound(locals.locale, scope, 'errors.destinationNotFound')
  },
  delete: async ({ request, locals }) => {
    const form = await request.formData()
    if (!await deleteDestination(db, admin(locals), Number(form.get('id'))))
      return notFound(locals.locale, `destination-${form.get('id')}`, 'errors.destinationNotFound')
  },
  plan: async ({ request, locals }) => {
    const form = await request.formData()
    const scope = `plan-${form.get('id')}`
    const values = fields(form, PLAN_FIELDS)

    // The existing-trip form sends a tripId, the new-trip form doesn't
    const target: PlanTarget = form.has('tripId')
      ? {
          tripId: Number(values.tripId),
        }
      : {
          trip: {
            title: null,
            startDate: values.startDate,
            endDate: values.endDate,
            visibility: values.visibility,
          },
        }

    const planned = await attempt(locals.locale, scope, values, () => planDestinationCommand(db, admin(locals), Number(form.get('id')), target))
    if (!planned.ok)
      return planned.failure

    return planned.result
      ? { scope, saved: true, geocodeFailed: planned.result.geocodeFailed }
      : notFound(locals.locale, scope, 'errors.destinationNotFound')
  },
}
