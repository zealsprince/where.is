import type { Db } from '../db/client.ts'
import { and, asc, eq, isNotNull } from 'drizzle-orm'
import { accessRequests, destinations, invites, loginTokens, subscriptions, trips, users } from '../db/schema.ts'

const guest = (id: number) => and(eq(users.id, id), eq(users.role, 'guest'))

export function listGuests(db: Db) {
  const guests = db.select({
    id: users.id,
    email: users.email,
    name: users.name,
    createdAt: users.createdAt,
    lastLoginAt: users.lastLoginAt,
  })
    .from(users)
    .where(eq(users.role, 'guest'))
    .orderBy(asc(users.email))
    .all()

  const follows = db.select({
    userId: subscriptions.userId,
    trip: trips.title,
    place: destinations.name,
  })
    .from(subscriptions)
    .leftJoin(trips, eq(trips.id, subscriptions.tripId))
    .leftJoin(destinations, eq(destinations.id, subscriptions.destinationId))
    .orderBy(asc(trips.title), asc(destinations.name))
    .all()

  // The note I wrote on the invite is often the only hint at who an address belongs to
  const notes = new Map(db.select({ userId: invites.usedBy, note: invites.note })
    .from(invites)
    .where(and(isNotNull(invites.usedBy), isNotNull(invites.note)))
    .all()
    .map(({ userId, note }) => [userId, note]))

  return guests.map((user) => {
    const mine = follows.filter(row => row.userId === user.id)

    return {
      ...user,
      inviteNote: notes.get(user.id) ?? null,
      // The row with neither a trip nor a place is the one that follows everything
      followsEverything: mine.some(row => row.trip === null && row.place === null),
      trips: mine.flatMap(row => row.trip ?? []),
      places: mine.flatMap(row => row.place ?? []),
    }
  })
}

export function renameGuest(db: Db, id: number, name: string | null) {
  return db.update(users)
    .set({ name: name?.trim() || null })
    .where(guest(id))
    .returning({ id: users.id, email: users.email, name: users.name })
    .get()
}

// Sessions, API keys, follows and queued postcards go with the row. The owner can't be removed here, the role filter sees to that
export function removeGuest(db: Db, id: number) {
  return db.transaction((tx) => {
    const user = tx.select({ id: users.id, email: users.email, name: users.name }).from(users).where(guest(id)).get()
    if (!user)
      return undefined

    // The invite keeps its place in the list, it just forgets who used it
    tx.update(invites).set({ usedBy: null }).where(eq(invites.usedBy, id)).run()

    // An approved request left behind would hide a new one from the pending list, and a sign-in link still in their inbox is dead weight
    tx.delete(accessRequests).where(eq(accessRequests.email, user.email)).run()
    tx.delete(loginTokens).where(eq(loginTokens.email, user.email)).run()

    tx.delete(users).where(eq(users.id, id)).run()
    return user
  })
}
