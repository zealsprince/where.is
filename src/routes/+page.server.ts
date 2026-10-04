import type { PageServerLoad } from './$types'
import { desc } from 'drizzle-orm'
import { db } from '#lib/server/db/index.ts'
import { trips } from '#lib/server/db/schema.ts'

export const load: PageServerLoad = () => {
  return {
    trips: db.select().from(trips).orderBy(desc(trips.startDate)).all(),
  }
}
