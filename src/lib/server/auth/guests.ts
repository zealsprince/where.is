import type { Db } from '../db/client.ts'
import type { Actor } from '../policy.ts'
import { and, asc, eq, inArray, isNotNull, or, sql } from 'drizzle-orm'
import { accessRequests, destinations, guests, invites, loginTokens, subscriptions, tripMembers, trips, users } from '../db/schema.ts'
import { forgetTags } from '../members.ts'
import { guestsEditableBy, invitesEditableBy, membersOfOwnTripsOf, requestsEditableBy } from '../policy.ts'
import { followsAll } from '../subscriptions.ts'

// Someone this actor has let in
const guestOf = (actor: Actor) => sql`${users.id} in (select ${guests.guestId} from ${guests} where ${guestsEditableBy(actor)})`

// Of a guest's follows, the ones that are anything to me: my trips, my places, and the follow of everything of mine
function followsOf(actor: Actor) {
  return or(
    followsAll(actor.id),
    eq(trips.ownerId, actor.id),
    eq(destinations.ownerId, actor.id),
  )
}

export async function listGuests(db: Db, actor: Actor) {
  const listed = await db.select({
    id: users.id,
    email: users.email,
    name: users.name,
    createdAt: users.createdAt,
    lastLoginAt: users.lastLoginAt,
  })
    .from(users)
    .where(guestOf(actor))
    .orderBy(asc(users.email))

  const follows = listed.length
    ? await db.select({
        userId: subscriptions.userId,
        trip: trips.title,
        place: destinations.name,
      })
        .from(subscriptions)
        .leftJoin(trips, eq(trips.id, subscriptions.tripId))
        .leftJoin(destinations, eq(destinations.id, subscriptions.destinationId))
        .where(and(inArray(subscriptions.userId, listed.map(user => user.id)), followsOf(actor)))
        // Spelled out because Postgres sorts nulls to the other end from SQLite
        .orderBy(sql`${asc(trips.title)} nulls first`, asc(destinations.name))
    : []

  // The note I wrote on the invite is often the only hint at who an address belongs to
  const notes = new Map((await db.select({ userId: invites.usedBy, note: invites.note })
    .from(invites)
    .where(and(invitesEditableBy(actor), isNotNull(invites.usedBy), isNotNull(invites.note))))
    .map(({ userId, note }) => [userId, note]))

  return listed.map((user) => {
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

// The name is the guest's own row, so an owner can never be renamed through here, whoever's guest they are
export async function renameGuest(db: Db, actor: Actor, id: number, name: string | null) {
  const [row] = await db.update(users)
    .set({ name: name?.trim() || null })
    .where(and(eq(users.id, id), eq(users.role, 'guest'), guestOf(actor)))
    .returning({ id: users.id, email: users.email, name: users.name })
  return row
}

// Showing someone out takes what tied them to me: being my guest, my invite's memory of them, their request to me,
// the trips of mine I put them on and their follows of my things. The row itself, with its sessions, keys, follows and
// queued postcards, only goes when nobody else has them as a guest. An owner's row never goes, the role filter sees to
// that
export async function removeGuest(db: Db, actor: Actor, id: number) {
  return db.transaction(async (tx) => {
    const [user] = await tx.select({
      id: users.id,
      email: users.email,
      name: users.name,
      role: users.role,
      space: users.space,
      signedUpAt: users.signedUpAt,
    })
      .from(users)
      .where(and(eq(users.id, id), guestOf(actor)))
    if (!user)
      return undefined

    await tx.delete(guests).where(and(eq(guests.guestId, id), guestsEditableBy(actor)))

    // Only my guests can be on my trips, and the policy trusts that: a membership left behind would keep a private
    // trip open to someone I've shown out
    const tagged = await tx.delete(tripMembers).where(and(eq(tripMembers.userId, id), membersOfOwnTripsOf(actor))).returning({ tripId: tripMembers.tripId })
    await forgetTags(tx, id, tagged.map(row => row.tripId))

    // The invite keeps its place in the list, it just forgets who used it
    await tx.update(invites).set({ usedBy: null }).where(and(eq(invites.usedBy, id), invitesEditableBy(actor)))

    // An approved request left behind would hide a new one from the pending list
    await tx.delete(accessRequests).where(and(eq(accessRequests.email, user.email), requestsEditableBy(actor)))

    const [elsewhere] = await tx.select({ id: guests.id }).from(guests).where(eq(guests.guestId, id)).limit(1)
    // Someone with a space of their own, open, closed or asked for, keeps their account whoever shows them out. Their
    // trips name them as owner, and the account is theirs to sign in with, not mine to delete. So does someone who
    // made their account themselves: it was never mine to begin with
    if (elsewhere || user.role !== 'guest' || user.space || user.signedUpAt) {
      const mine = sql`(${subscriptions.tripId} in (select ${trips.id} from ${trips} where ${trips.ownerId} = ${actor.id}) or ${subscriptions.destinationId} in (select ${destinations.id} from ${destinations} where ${destinations.ownerId} = ${actor.id}) or ${followsAll(actor.id)})`
      await tx.delete(subscriptions).where(and(eq(subscriptions.userId, id), mine))
      return { id: user.id, email: user.email, name: user.name }
    }

    // A sign-in link still in their inbox is dead weight
    await tx.delete(loginTokens).where(eq(loginTokens.email, user.email))
    await tx.delete(users).where(and(eq(users.id, id), eq(users.role, 'guest')))
    return { id: user.id, email: user.email, name: user.name }
  })
}
