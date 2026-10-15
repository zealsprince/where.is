import type { PageServerLoad } from './$types'
import { redirect } from '@sveltejs/kit'
import { desc } from 'drizzle-orm'
import { db } from '#lib/server/db/index.ts'
import { trips } from '#lib/server/db/schema.ts'
import { tripVisibleTo } from '#lib/server/visibility.ts'

export const load: PageServerLoad = ({ locals }) => {
  const { user } = locals
  if (!user)
    redirect(303, '/login')

  return {
    profile: {
      email: user.email,
      name: user.name,
      role: user.role,
      createdAt: user.createdAt,
    },
    trips: db.select({
      id: trips.id,
      slug: trips.slug,
      title: trips.title,
      startDate: trips.startDate,
    })
      .from(trips)
      .where(tripVisibleTo(user))
      .orderBy(desc(trips.startDate))
      .all(),
  }
}
