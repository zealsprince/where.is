import type { Actions, PageServerLoad } from './$types'
import { desc, eq } from 'drizzle-orm'
import { db } from '#lib/server/db/index.ts'
import { notifications, trips, users } from '#lib/server/db/schema.ts'
import { runOutbox } from '#lib/server/notifications.ts'

export const load: PageServerLoad = () => {
  return {
    rows: db.select({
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
      .orderBy(desc(notifications.id))
      .limit(100)
      .all(),
  }
}

export const actions: Actions = {
  send: async () => {
    return runOutbox(db, { force: true })
  },
}
