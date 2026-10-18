import type { Actions, PageServerLoad } from './$types'
import { resolve } from '$app/paths'
import { redirect } from '@sveltejs/kit'
import { and, desc, eq, isNotNull } from 'drizzle-orm'
import { db } from '#lib/server/db/index.ts'
import { subscriptions, trips } from '#lib/server/db/schema.ts'
import { follow, followsEverything, unfollow } from '#lib/server/subscriptions.ts'
import { tripVisibleTo } from '#lib/server/visibility.ts'

function signedIn(locals: App.Locals) {
  if (!locals.user)
    redirect(303, resolve('/login'))
  return locals.user
}

export const load: PageServerLoad = ({ locals }) => {
  const user = signedIn(locals)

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
    followsEverything: followsEverything(db, user.id),
    followed: db.select({
      id: trips.id,
      slug: trips.slug,
      title: trips.title,
    })
      .from(subscriptions)
      .innerJoin(trips, eq(trips.id, subscriptions.tripId))
      .where(and(eq(subscriptions.userId, user.id), isNotNull(subscriptions.tripId), tripVisibleTo(user)))
      .orderBy(desc(trips.startDate))
      .all(),
  }
}

export const actions: Actions = {
  followAll: ({ locals }) => {
    follow(db, signedIn(locals).id, null)
  },
  unfollowAll: ({ locals }) => {
    unfollow(db, signedIn(locals).id, null)
  },
  unfollow: async ({ request, locals }) => {
    const user = signedIn(locals)
    const tripId = Number((await request.formData()).get('tripId'))
    if (Number.isInteger(tripId))
      unfollow(db, user.id, tripId)
  },
}
