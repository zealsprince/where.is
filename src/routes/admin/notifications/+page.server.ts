import type { Actions, PageServerLoad } from './$types'
import { error } from '@sveltejs/kit'
import { and, desc, eq, or, sql } from 'drizzle-orm'
import { createT } from '#lib/i18n/index.ts'
import { admin } from '#lib/server/auth/guard.ts'
import { db } from '#lib/server/db/index.ts'
import { destinations, notifications, trips, users } from '#lib/server/db/schema.ts'
import { runOutbox } from '#lib/server/notifications.ts'
import { canRunOutbox, destinationsEditableBy, tripsEditableBy } from '#lib/server/policy.ts'

// The outbox is the site's, so a traveller's admin has no page here
function outbox(locals: App.Locals) {
  const user = admin(locals)
  if (!canRunOutbox(user))
    error(404, createT(locals.locale)('errors.notFound'))
  return user
}

export const load: PageServerLoad = async ({ locals }) => {
  const user = outbox(locals)

  return {
    rows: await db.select({
      id: notifications.id,
      email: users.email,
      kind: notifications.kind,
      trip: trips.title,
      count: notifications.count,
      createdAt: notifications.createdAt,
      sentAt: notifications.sentAt,
      attempts: notifications.attempts,
      lastError: notifications.lastError,
    })
      .from(notifications)
      .innerJoin(users, eq(users.id, notifications.userId))
      .leftJoin(trips, eq(trips.id, notifications.tripId))
      // Postcards about my own trips and places. Who they went to is mine to know, nobody else's
      .where(or(
        tripsEditableBy(user),
        and(eq(notifications.kind, 'destination'), sql`${notifications.refId} in (select ${destinations.id} from ${destinations} where ${destinationsEditableBy(user)})`),
      ))
      .orderBy(desc(notifications.id))
      .limit(100),
  }
}

export const actions: Actions = {
  send: async ({ locals }) => {
    outbox(locals)
    return runOutbox(db, { force: true })
  },
}
