import type { PageServerLoad } from './$types'
import { desc } from 'drizzle-orm'
import { db } from '#lib/server/db/index.ts'
import { trips } from '#lib/server/db/schema.ts'
import { tripVisibleTo } from '#lib/server/visibility.ts'

export const load: PageServerLoad = ({ locals }) => {
  return {
    trips: db.select().from(trips).where(tripVisibleTo(locals.user)).orderBy(desc(trips.startDate)).all(),
  }
}
