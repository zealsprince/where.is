import type { Db } from './db/client.ts'
import type { Destination, Notification, Trip, User } from './db/schema.ts'
import type { Email } from './email.ts'
import type { LetterSection } from './letter.ts'
import type { Actor } from './policy.ts'
import { ORIGIN } from '$app/env/private'
import { and, asc, count, eq, gte, inArray, isNull, lt, or, sql } from 'drizzle-orm'
import { groupBy } from '#lib/group.ts'
import { createT, DEFAULT_LOCALE, formatDate } from '#lib/i18n/index.ts'
import { POSTCARDS } from '#lib/postcards.ts'
import { destinations, journalEntries, notifications, subscriptions, trips, users } from './db/schema.ts'
import { letterEmail, sendEmail } from './email.ts'
import { canReadDestination, canReadTrip, canRunOutbox, destinationsEditableBy, isSiteOwner, landingShown, tripsOwnedBy } from './policy.ts'
import { destinationFollowerIds, followsAll, unsubscribeToken } from './subscriptions.ts'

export const DEBOUNCE_MS = 5 * 60 * 1000
export const MAX_ATTEMPTS = 6
const TICK_MS = 60 * 1000

export type Send = (email: Email) => Promise<{ error: { message: string } | null }>

export interface EnqueueInput {
  kind: Notification['kind']
  tripId: number
  refId?: number | null
  count?: number
  // Whoever wrote the entry or put up the photos, who needs no postcard about their own work
  by?: number
}

// Only the followers who may read the trip, and never its own owner or whoever did the thing
async function mayRead(db: Pick<Db, 'select'>, users: User[], trip: Pick<Trip, 'id' | 'ownerId' | 'visibility'>, by?: number) {
  const allowed: User[] = []
  for (const user of users) {
    if (user.id !== trip.ownerId && user.id !== by && await canReadTrip(db, user, trip))
      allowed.push(user)
  }
  return allowed
}

// Following everything covers the one space it was chosen for, so a follower of mine never starts hearing about a
// traveller's public trips, and a traveller's followers never hear about mine
export async function recipientsFor(db: Pick<Db, 'select' | 'selectDistinct'>, tripId: number, by?: number): Promise<User[]> {
  const [trip] = await db.select({ id: trips.id, ownerId: trips.ownerId, visibility: trips.visibility }).from(trips).where(eq(trips.id, tripId))
  if (!trip)
    return []

  const followers = (await db.selectDistinct({ user: users })
    .from(subscriptions)
    .innerJoin(users, eq(users.id, subscriptions.userId))
    .where(or(eq(subscriptions.tripId, tripId), followsAll(trip.ownerId)))
    .orderBy(asc(users.id)))
    .map(row => row.user)

  return mayRead(db, followers, trip, by)
}

// Unsent rows that still get retried, the ones that gave up stay unsent for admin to see
const pending = () => and(isNull(notifications.sentAt), lt(notifications.attempts, MAX_ATTEMPTS))

// How the outbox stands, for the overview: postcards about my own trips and places still to go, and the ones it gave
// up on. Null for anyone the outbox isn't for
export async function outboxTally(db: Pick<Db, 'select'>, user: Actor) {
  if (!canRunOutbox(user))
    return null

  const unsent = and(isNull(notifications.sentAt), or(
    sql`${notifications.tripId} in (select ${trips.id} from ${trips} where ${tripsOwnedBy(user)})`,
    and(eq(notifications.kind, 'destination'), sql`${notifications.refId} in (select ${destinations.id} from ${destinations} where ${destinationsEditableBy(user)})`),
  ))
  const total = async (attempts: ReturnType<typeof lt>) =>
    (await db.select({
      total: count(),
    }).from(notifications).where(and(unsent, attempts)))[0]?.total ?? 0

  return {
    waiting: await total(lt(notifications.attempts, MAX_ATTEMPTS)),
    gaveUp: await total(gte(notifications.attempts, MAX_ATTEMPTS)),
  }
}

// Everyone following everything in the trip's space hears about the trip itself, so a destination row would only say it
// twice. A follower who can no longer see the place, held back since they followed it, hears nothing about it
export async function destinationRecipientsFor(db: Pick<Db, 'select'>, destinationId: number, tripId: number): Promise<User[]> {
  const [trip] = await db.select({ id: trips.id, ownerId: trips.ownerId, visibility: trips.visibility }).from(trips).where(eq(trips.id, tripId))
  const [place] = await db.select({ ownerId: destinations.ownerId, visibility: destinations.visibility }).from(destinations).where(eq(destinations.id, destinationId))
  if (!trip || !place)
    return []

  const told = new Set([
    ...await db.select({ userId: subscriptions.userId }).from(subscriptions).where(followsAll(trip.ownerId)),
    ...await db.select({ userId: notifications.userId })
      .from(notifications)
      .where(and(pending(), eq(notifications.tripId, tripId), eq(notifications.kind, 'trip'))),
  ].map(row => row.userId))

  const ids = (await destinationFollowerIds(db, destinationId)).filter(id => !told.has(id))
  if (!ids.length)
    return []

  const followers = await mayRead(db, await db.select()
    .from(users)
    .where(inArray(users.id, ids))
    .orderBy(asc(users.id)), trip)

  const readers: User[] = []
  for (const user of followers) {
    if (await canReadDestination(db, user, place))
      readers.push(user)
  }

  return readers
}

export async function enqueue(db: Db, { kind, tripId, refId = null, count = 1, by }: EnqueueInput) {
  if (!POSTCARDS)
    return 0

  return db.transaction(async (tx) => {
    const recipients = await recipientsFor(tx, tripId, by)
    for (const user of recipients) {
      const existing = kind === 'photos'
        ? (await tx.select()
            .from(notifications)
            .where(and(pending(), eq(notifications.userId, user.id), eq(notifications.tripId, tripId), eq(notifications.kind, 'photos'))))[0]
        : undefined
      if (existing) {
        // Moving createdAt along keeps a burst of uploads inside one debounce window
        await tx.update(notifications)
          .set({
            count: existing.count + count,
            createdAt: new Date().toISOString(),
          })
          .where(eq(notifications.id, existing.id))
      }
      else {
        await tx.insert(notifications).values({
          userId: user.id,
          kind,
          tripId,
          refId,
          count,
        })
      }
    }
    return recipients.length
  })
}

export async function enqueueDestination(db: Db, { id, tripId }: Pick<Destination, 'id' | 'tripId'>) {
  if (!POSTCARDS || tripId === null)
    return 0

  return db.transaction(async (tx) => {
    const recipients = await destinationRecipientsFor(tx, id, tripId)
    for (const user of recipients) {
      await tx.insert(notifications).values({
        userId: user.id,
        kind: 'destination',
        tripId,
        refId: id,
      })
    }
    return recipients.length
  })
}

export async function notifyTripPublished(db: Db, trip: Pick<Trip, 'id' | 'visibility'>) {
  if (trip.visibility === 'private')
    return 0
  return enqueue(db, { kind: 'trip', tripId: trip.id })
}

interface Item {
  row: Notification
  // by and space are set for a traveller's trip, so a postcard says whose it is and links into their space
  trip: Pick<Trip, 'id' | 'slug' | 'title' | 'visibility'> & { by?: string | null, space?: string | null }
  entry: { title: string | null, date: string } | null
  destination: Pick<Destination, 'name'> | null
}

const KIND_ORDER: Record<Notification['kind'], number> = {
  tagged: 0,
  destination: 1,
  trip: 2,
  journal: 3,
  photos: 4,
}

function digest(user: User, items: Item[], unsubscribeUrl: string): Email {
  const locale = user.locale ?? DEFAULT_LOCALE
  const t = createT(locale)
  const sections = [
    ...groupBy(items, item => item.trip.id).values(),
  ].map((group): LetterSection => {
    const { trip } = group[0]
    const lines = group
      .toSorted((a, b) => KIND_ORDER[a.row.kind] - KIND_ORDER[b.row.kind] || a.row.id - b.row.id)
      .map(({ row, entry, destination }) => {
        // The lines that speak as me say who's speaking when it's a traveller's trip
        if (row.kind === 'destination') {
          return {
            text: trip.by
              ? t('email.digest.destinationBy', { who: trip.by, name: destination!.name })
              : t('email.digest.destination', { name: destination!.name }),
          }
        }
        if (row.kind === 'trip') {
          return {
            text: t('email.digest.trip', { title: trip.title }),
          }
        }
        if (row.kind === 'tagged') {
          return {
            text: trip.by
              ? t('email.digest.taggedBy', { who: trip.by })
              : t('email.digest.tagged'),
          }
        }
        if (row.kind === 'journal') {
          return {
            text: t('email.digest.journal', { title: entry!.title ?? formatDate(locale, entry!.date) }),
          }
        }

        return {
          text: row.count === 1
            ? t('email.digest.photo')
            : t('email.digest.photos', { count: row.count }),
        }
      })

    return {
      title: trip.by
        ? t('email.digest.tripBy', { title: trip.title, name: trip.by })
        : trip.title,
      lines,
      link: {
        label: t('email.digest.open'),
        url: trip.space
          ? `${ORIGIN}/@${trip.space}/trips/${trip.slug}`
          : `${ORIGIN}/trips/${trip.slug}`,
      },
    }
  })

  return letterEmail(user.email, t('email.digest.subject'), {
    locale,
    name: user.name,
    intro: t('email.digest.intro'),
    sections,
    footer: [
      {
        label: t('email.digest.manage'),
        url: `${ORIGIN}/me`,
      },
      {
        label: t('email.digest.unsubscribe'),
        url: unsubscribeUrl,
      },
    ],
  }, {
    // Mail clients turn this into their own unsubscribe button. It opens the page, which asks before doing anything
    'List-Unsubscribe': `<${unsubscribeUrl}>`,
  })
}

function refIds(rows: Notification[], kind: Notification['kind']) {
  return rows.flatMap(row => row.kind === kind && row.refId !== null
    ? [row.refId]
    : [])
}

async function itemsFor(db: Db, user: User, rows: Notification[]) {
  const entryIds = refIds(rows, 'journal')
  const entries = new Map(entryIds.length
    ? (await db.select({ id: journalEntries.id, title: journalEntries.title, date: journalEntries.date })
        .from(journalEntries)
        .where(inArray(journalEntries.id, entryIds)))
        .map(entry => [entry.id, entry])
    : [])
  const destinationIds = refIds(rows, 'destination')
  const destinationsById = new Map(destinationIds.length
    ? (await db.select({
        id: destinations.id,
        name: destinations.name,
        ownerId: destinations.ownerId,
        visibility: destinations.visibility,
      })
        .from(destinations)
        .where(inArray(destinations.id, destinationIds)))
        .map(destination => [destination.id, destination])
    : [])

  const tripIds = new Set<number>()
  for (const { tripId } of rows) {
    if (tripId !== null)
      tripIds.add(tripId)
  }
  const tripsById = new Map(tripIds.size
    ? (await db.select({
        id: trips.id,
        ownerId: trips.ownerId,
        slug: trips.slug,
        title: trips.title,
        visibility: trips.visibility,
        ownerRole: users.role,
        ownerName: users.name,
        ownerHandle: users.handle,
      })
        .from(trips)
        .innerJoin(users, eq(users.id, trips.ownerId))
        .where(inArray(trips.id, [...tripIds])))
        .map(({ ownerRole, ownerName, ownerHandle, ...trip }) => {
          const site = isSiteOwner({ id: trip.ownerId, role: ownerRole })
          return [
            trip.id,
            {
              ...trip,
              by: site
                ? null
                : ownerName ?? (ownerHandle && `@${ownerHandle}`),
              // Mine sit at the root until the landing takes it, and the redirect there would only cost a hop
              space: site && !landingShown({ id: trip.ownerId, role: ownerRole, handle: ownerHandle })
                ? null
                : ownerHandle,
            },
          ]
        })
    : [])

  const items: Item[] = []
  const stale: number[] = []
  for (const row of rows) {
    const trip = row.tripId === null
      ? undefined
      : tripsById.get(row.tripId)
    const entry = row.kind === 'journal'
      ? entries.get(row.refId ?? -1) ?? null
      : null
    const destination = row.kind === 'destination'
      ? destinationsById.get(row.refId ?? -1) ?? null
      : null
    // The trip went private, the entry or destination got deleted since, or the destination is held back from them now
    if (!trip || !await canReadTrip(db, user, trip) || (row.kind === 'journal' && !entry) || (row.kind === 'destination' && !(destination && await canReadDestination(db, user, destination)))) {
      stale.push(row.id)
    }
    else {
      items.push({
        row,
        trip,
        entry,
        destination,
      })
    }
  }
  return { items, stale }
}

export async function processOutbox(db: Db, send: Send, { now = new Date(), force = false }: { now?: Date, force?: boolean } = {}) {
  let sent = 0
  let failed = 0
  try {
    const rows = await db.select({ row: notifications, user: users })
      .from(notifications)
      .innerJoin(users, eq(users.id, notifications.userId))
      .where(pending())
      .orderBy(asc(notifications.id))

    const byUser = new Map<number, { user: User, rows: Notification[] }>()
    for (const { row, user } of rows) {
      const group = byUser.get(user.id) ?? { user, rows: [] }
      group.rows.push(row)
      byUser.set(user.id, group)
    }

    const settled = new Date(now.getTime() - DEBOUNCE_MS).toISOString()
    const nowIso = now.toISOString()

    for (const { user, rows: userRows } of byUser.values()) {
      if (userRows.some(row => row.nextAttemptAt && row.nextAttemptAt > nowIso))
        continue
      if (!force && userRows.some(row => row.createdAt > settled))
        continue

      try {
        const { items, stale } = await itemsFor(db, user, userRows)
        if (stale.length)
          await db.delete(notifications).where(inArray(notifications.id, stale))
        if (!items.length)
          continue

        const ids = items.map(item => item.row.id)
        let error: { message: string } | null
        try {
          ({ error } = await send(digest(user, items, `${ORIGIN}/unsubscribe/${await unsubscribeToken(db, user.id)}`)))
        }
        catch (thrown) {
          error = {
            message: thrown instanceof Error
              ? thrown.message
              : String(thrown),
          }
        }

        if (!error) {
          await db.update(notifications).set({
            sentAt: new Date().toISOString(),
          }).where(inArray(notifications.id, ids))
          sent++
          continue
        }

        failed++
        await db.transaction(async (tx) => {
          for (const { row } of items) {
            const attempts = row.attempts + 1
            const givingUp = attempts >= MAX_ATTEMPTS
            await tx.update(notifications)
              .set({
                attempts,
                lastError: givingUp
                  ? `gave up: ${error.message}`
                  : error.message,
                nextAttemptAt: givingUp
                  ? null
                  : new Date(now.getTime() + 2 ** attempts * 60 * 1000).toISOString(),
              })
              .where(eq(notifications.id, row.id))
          }
        })
      }
      catch (thrown) {
        failed++
        console.error(`[notifications] couldn't process the outbox for ${user.email}:`, thrown)
      }
    }
  }
  catch (thrown) {
    console.error('[notifications] couldn\'t read the outbox:', thrown)
  }
  return { sent, failed }
}

let running = false

// The ticker and the admin's send-now share this, so two runs never pick up the same rows
export async function runOutbox(db: Db, options: { force?: boolean } = {}) {
  // Switched off, whatever was still waiting stays unsent
  if (!POSTCARDS)
    return { sent: 0, failed: 0, busy: false }
  if (running)
    return { sent: 0, failed: 0, busy: true }
  running = true
  try {
    return {
      ...await processOutbox(db, sendEmail, options),
      busy: false,
    }
  }
  finally {
    running = false
  }
}

export function startTicker(db: Db) {
  const timer = setInterval(() => {
    void runOutbox(db)
  }, TICK_MS)
  timer.unref()
  return timer
}
