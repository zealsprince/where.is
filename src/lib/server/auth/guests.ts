import type { Db } from '../db/client.ts'
import { and, asc, eq, isNotNull, sql } from 'drizzle-orm'
import { accessRequests, destinations, invites, loginTokens, subscriptions, trips, users } from '../db/schema.ts'

const guest = (id: number) => and(eq(users.id, id), eq(users.role, 'guest'))

export async function listGuests(db: Db) {
  const guests = await db.select({
    id: users.id,
    email: users.email,
    name: users.name,
    createdAt: users.createdAt,
    lastLoginAt: users.lastLoginAt,
  })
    .from(users)
    .where(eq(users.role, 'guest'))
    .orderBy(asc(users.email))

  const follows = await db.select({
    userId: subscriptions.userId,
    trip: trips.title,
    place: destinations.name,
  })
    .from(subscriptions)
    .leftJoin(trips, eq(trips.id, subscriptions.tripId))
    .leftJoin(destinations, eq(destinations.id, subscriptions.destinationId))
    // Spelled out because Postgres sorts nulls to the other end from SQLite
    .orderBy(sql`${asc(trips.title)} nulls first`, asc(destinations.name))

  // The note I wrote on the invite is often the only hint at who an address belongs to
  const notes = new Map((await db.select({ userId: invites.usedBy, note: invites.note })
    .from(invites)
    .where(and(isNotNull(invites.usedBy), isNotNull(invites.note))))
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

export async function renameGuest(db: Db, id: number, name: string | null) {
  const [row] = await db.update(users)
    .set({ name: name?.trim() || null })
    .where(guest(id))
    .returning({ id: users.id, email: users.email, name: users.name })
  return row
}

// Sessions, API keys, follows and queued postcards go with the row. The owner can't be removed here, the role filter sees to that
export async function removeGuest(db: Db, id: number) {
  return db.transaction(async (tx) => {
    const [user] = await tx.select({ id: users.id, email: users.email, name: users.name }).from(users).where(guest(id))
    if (!user)
      return undefined

    // The invite keeps its place in the list, it just forgets who used it
    await tx.update(invites).set({ usedBy: null }).where(eq(invites.usedBy, id))

    // An approved request left behind would hide a new one from the pending list, and a sign-in link still in their inbox is dead weight
    await tx.delete(accessRequests).where(eq(accessRequests.email, user.email))
    await tx.delete(loginTokens).where(eq(loginTokens.email, user.email))

    await tx.delete(users).where(eq(users.id, id))
    return user
  })
}
