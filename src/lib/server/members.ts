import type { Db } from './db/client.ts'
import type { Actor, MemberKind, Viewer } from './policy.ts'
import { and, asc, desc, eq, inArray, isNull, ne, sql } from 'drizzle-orm'
import { POSTCARDS } from '#lib/postcards.ts'
import { MEMBER_KINDS } from '#lib/visibility.ts'
import { notifications, subscriptions, tripMembers, trips, users } from './db/schema.ts'
import { canSeeNames, membersEditableBy, membershipsLeavableBy, taggableBy, tripsEditableBy } from './policy.ts'

function memberKind(value: unknown): MemberKind | null {
  return (MEMBER_KINDS as readonly unknown[]).includes(value)
    ? value as MemberKind
    : null
}

// Who was on a trip, for a reader of it. Only names, and only to someone signed in. Whether they may read the trip at
// all is for the caller to have checked
export async function namesOn(db: Db, viewer: Viewer, tripId: number) {
  if (!canSeeNames(viewer))
    return []

  return db.select({ id: users.id, name: users.name, kind: tripMembers.kind })
    .from(tripMembers)
    .innerJoin(users, eq(users.id, tripMembers.userId))
    .where(eq(tripMembers.tripId, tripId))
    .orderBy(asc(tripMembers.createdAt), asc(tripMembers.id))
}

// Everyone on one of the actor's trips, with their address, for its owner to manage
export async function listMembers(db: Db, actor: Actor, tripId: number) {
  return db.select({
    id: users.id,
    email: users.email,
    name: users.name,
    kind: tripMembers.kind,
  })
    .from(tripMembers)
    .innerJoin(users, eq(users.id, tripMembers.userId))
    .where(and(eq(tripMembers.tripId, tripId), membersEditableBy(actor)))
    .orderBy(asc(tripMembers.createdAt), asc(tripMembers.id))
}

// The actor's guests who aren't on this trip yet, the ones they could put on it
export async function taggable(db: Db, actor: Actor, tripId: number) {
  return db.select({ id: users.id, email: users.email, name: users.name })
    .from(users)
    .where(and(
      taggableBy(users.id, actor),
      sql`${users.id} not in (select ${tripMembers.userId} from ${tripMembers} where ${eq(tripMembers.tripId, tripId)})`,
    ))
    .orderBy(asc(users.email))
}

// Puts one of the actor's guests on one of the actor's trips, or changes what they are on it. Undefined when the trip
// isn't the actor's or the person isn't their guest, which reads the same as neither being there
export async function setMember(db: Db, actor: Actor, tripId: number, userId: number, kind: unknown) {
  const as = memberKind(kind)
  if (!as)
    return undefined

  return db.transaction(async (tx) => {
    const [trip] = await tx.select({ id: trips.id, ownerId: trips.ownerId })
      .from(trips)
      .where(and(eq(trips.id, tripId), tripsEditableBy(actor)))
    if (!trip)
      return undefined

    // Never the trip's own owner, who is on it already in every way that counts
    const [user] = await tx.select({ id: users.id })
      .from(users)
      .where(and(eq(users.id, userId), ne(users.id, trip.ownerId), taggableBy(users.id, actor)))
    if (!user)
      return undefined

    const [existing] = await tx.select({ id: tripMembers.id }).from(tripMembers).where(and(eq(tripMembers.tripId, trip.id), eq(tripMembers.userId, user.id)))
    if (existing) {
      const [changed] = await tx.update(tripMembers).set({ kind: as }).where(eq(tripMembers.id, existing.id)).returning()
      return changed
    }

    const [added] = await tx.insert(tripMembers).values({ tripId: trip.id, userId: user.id, kind: as }).returning()
    await enqueueTagged(tx, trip.id, user.id)
    return added
  })
}

// Takes someone off one of the actor's trips. Whatever it let them see or change goes with it, at once
export async function removeMember(db: Db, actor: Actor, tripId: number, userId: number) {
  return db.transaction(async (tx) => {
    const [removed] = await tx.delete(tripMembers)
      .where(and(eq(tripMembers.tripId, tripId), eq(tripMembers.userId, userId), membersEditableBy(actor)))
      .returning()
    if (removed)
      await forgetTags(tx, removed.userId, [removed.tripId])
    return removed
  })
}

// Takes the actor off a trip they were put on
export async function leaveTrip(db: Db, actor: Actor, tripId: number) {
  return db.transaction(async (tx) => {
    const [removed] = await tx.delete(tripMembers)
      .where(and(eq(tripMembers.tripId, tripId), membershipsLeavableBy(actor)))
      .returning()
    if (removed)
      await forgetTags(tx, removed.userId, [removed.tripId])
    return removed
  })
}

// A postcard telling someone they were put on a trip, sent with the rest by the outbox. Postcards are something a
// reader asks for by following, so it only goes to someone who follows anything at all. Unsubscribing drops every
// follow, so it never reaches them. Only a row, so it's fine inside the transaction that added them
async function enqueueTagged(db: Pick<Db, 'select' | 'insert'>, tripId: number, userId: number) {
  if (!POSTCARDS)
    return

  const [follows] = await db.select({ id: subscriptions.id }).from(subscriptions).where(eq(subscriptions.userId, userId)).limit(1)
  if (follows)
    await db.insert(notifications).values({ userId, kind: 'tagged', tripId })
}

// A postcard still waiting to say they were put on the trip would now say something untrue
export async function forgetTags(db: Pick<Db, 'delete'>, userId: number, tripIds: number[]) {
  if (!tripIds.length)
    return

  await db.delete(notifications).where(and(
    eq(notifications.kind, 'tagged'),
    eq(notifications.userId, userId),
    inArray(notifications.tripId, tripIds),
    isNull(notifications.sentAt),
  ))
}

// The trips someone's been put on, for their own page
export async function tripsOn(db: Db, actor: Actor) {
  return db.select({
    id: trips.id,
    slug: trips.slug,
    title: trips.title,
    kind: tripMembers.kind,
  })
    .from(tripMembers)
    .innerJoin(trips, eq(trips.id, tripMembers.tripId))
    .where(membershipsLeavableBy(actor))
    .orderBy(desc(trips.startDate))
}
