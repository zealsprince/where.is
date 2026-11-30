import type { Db } from './db/client.ts'
import type { Destination, Notification, Ping, Trip, User } from './db/schema.ts'
import type { Email } from './email.ts'
import type { LetterSection } from './letter.ts'
import { ORIGIN } from '$app/env/private'
import { and, asc, eq, inArray, isNull, lt, ne, or } from 'drizzle-orm'
import { createT, DEFAULT_LOCALE, formatDate } from '#lib/i18n/index.ts'
import { destinations, journalEntries, notifications, pings, subscriptions, trips, users } from './db/schema.ts'
import { letterEmail, sendEmail } from './email.ts'
import { destinationFollowerIds, unsubscribeToken } from './subscriptions.ts'
import { pingVisibleTo, visibleVisibilities } from './visibility.ts'

export const DEBOUNCE_MS = 5 * 60 * 1000
export const MAX_ATTEMPTS = 6
const TICK_MS = 60 * 1000

export type Send = (email: Email) => Promise<{ error: { message: string } | null }>

export interface EnqueueInput {
  kind: Notification['kind']
  tripId: number
  refId?: number | null
  count?: number
}

const everything = and(isNull(subscriptions.tripId), isNull(subscriptions.destinationId))

// Without a trip only the everything-followers are asked, and a ping has to pass its own visibility too
export function recipientsFor(db: Pick<Db, 'select' | 'selectDistinct'>, tripId: number | null, pingVisibility?: Trip['visibility']): User[] {
  const trip = tripId === null
    ? null
    : db.select({ visibility: trips.visibility }).from(trips).where(eq(trips.id, tripId)).get()
  if (trip === undefined)
    return []

  const followers = db.selectDistinct({ user: users })
    .from(subscriptions)
    .innerJoin(users, eq(users.id, subscriptions.userId))
    .where(and(
      tripId === null
        ? everything
        : or(eq(subscriptions.tripId, tripId), everything),
      ne(users.role, 'owner'),
    ))
    .orderBy(asc(users.id))
    .all()
    .map(row => row.user)

  return followers.filter(user => pingVisibility
    ? pingVisibleTo(user, { visibility: pingVisibility, tripVisibility: trip?.visibility ?? null })
    : trip && visibleVisibilities(user).includes(trip.visibility))
}

// Unsent rows that still get retried, the ones that gave up stay unsent for admin to see
const pending = and(isNull(notifications.sentAt), lt(notifications.attempts, MAX_ATTEMPTS))

// Everyone following everything hears about the trip itself, so a destination row would only say it twice
export function destinationRecipientsFor(db: Pick<Db, 'select'>, destinationId: number, tripId: number): User[] {
  const trip = db.select({ visibility: trips.visibility }).from(trips).where(eq(trips.id, tripId)).get()
  if (!trip)
    return []

  const told = new Set([
    ...db.select({ userId: subscriptions.userId }).from(subscriptions).where(everything).all(),
    ...db.select({ userId: notifications.userId })
      .from(notifications)
      .where(and(pending, eq(notifications.tripId, tripId), eq(notifications.kind, 'trip')))
      .all(),
  ].map(row => row.userId))

  const ids = destinationFollowerIds(db, destinationId).filter(id => !told.has(id))
  if (!ids.length)
    return []

  return db.select()
    .from(users)
    .where(and(inArray(users.id, ids), ne(users.role, 'owner')))
    .orderBy(asc(users.id))
    .all()
    .filter(user => visibleVisibilities(user).includes(trip.visibility))
}

export function enqueue(db: Db, { kind, tripId, refId = null, count = 1 }: EnqueueInput) {
  return db.transaction((tx) => {
    const recipients = recipientsFor(tx, tripId)
    for (const user of recipients) {
      const existing = kind === 'photos'
        ? tx.select()
            .from(notifications)
            .where(and(pending, eq(notifications.userId, user.id), eq(notifications.tripId, tripId), eq(notifications.kind, 'photos')))
            .get()
        : undefined
      if (existing) {
        // Moving createdAt along keeps a burst of uploads inside one debounce window
        tx.update(notifications)
          .set({
            count: existing.count + count,
            createdAt: new Date().toISOString(),
          })
          .where(eq(notifications.id, existing.id))
          .run()
      }
      else {
        tx.insert(notifications).values({
          userId: user.id,
          kind,
          tripId,
          refId,
          count,
        }).run()
      }
    }
    return recipients.length
  })
}

export function enqueuePing(db: Db, ping: Pick<Ping, 'id' | 'tripId' | 'visibility'>) {
  return db.transaction((tx) => {
    const recipients = recipientsFor(tx, ping.tripId, ping.visibility)
    for (const user of recipients) {
      tx.insert(notifications).values({
        userId: user.id,
        kind: 'ping',
        tripId: ping.tripId,
        refId: ping.id,
      }).run()
    }
    return recipients.length
  })
}

export function enqueueDestination(db: Db, { id, tripId }: Pick<Destination, 'id' | 'tripId'>) {
  if (tripId === null)
    return 0

  return db.transaction((tx) => {
    const recipients = destinationRecipientsFor(tx, id, tripId)
    for (const user of recipients) {
      tx.insert(notifications).values({
        userId: user.id,
        kind: 'destination',
        tripId,
        refId: id,
      }).run()
    }
    return recipients.length
  })
}

export function notifyTripPublished(db: Db, trip: Pick<Trip, 'id' | 'visibility'>) {
  if (trip.visibility === 'private')
    return 0
  return enqueue(db, { kind: 'trip', tripId: trip.id })
}

interface Item {
  row: Notification
  // Null for a ping without a trip
  trip: Pick<Trip, 'id' | 'slug' | 'title' | 'visibility'> | null
  entry: { title: string | null, date: string } | null
  ping: Pick<Ping, 'place' | 'note'> | null
  destination: Pick<Destination, 'name'> | null
}

const KIND_ORDER: Record<Notification['kind'], number> = {
  destination: 0,
  trip: 1,
  journal: 2,
  photos: 3,
  ping: 4,
}

function digest(user: User, items: Item[], unsubscribeUrl: string): Email {
  const locale = user.locale ?? DEFAULT_LOCALE
  const t = createT(locale)
  const byTrip = new Map<number | null, Item[]>()
  for (const item of items) {
    const key = item.trip?.id ?? null
    byTrip.set(key, [
      ...byTrip.get(key) ?? [],
      item,
    ])
  }

  // Check-ins without a trip go last
  const sections = [
    ...byTrip.values(),
  ].toSorted((a, b) => Number(!a[0].trip) - Number(!b[0].trip)).map((group): LetterSection => {
    const { trip } = group[0]
    const lines = group
      .toSorted((a, b) => KIND_ORDER[a.row.kind] - KIND_ORDER[b.row.kind] || a.row.id - b.row.id)
      .map(({ row, entry, ping, destination }) => {
        if (row.kind === 'ping') {
          return {
            text: t('email.digest.ping', { place: ping!.place }),
            detail: ping!.note,
          }
        }
        if (row.kind === 'destination') {
          return {
            text: t('email.digest.destination', { name: destination!.name }),
          }
        }
        if (row.kind === 'trip') {
          return {
            text: t('email.digest.trip', { title: trip!.title }),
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
      title: trip?.title ?? t('email.digest.checkIns'),
      lines,
      link: {
        label: t('email.digest.open'),
        url: trip
          ? `${ORIGIN}/trips/${trip.slug}`
          : `${ORIGIN}/`,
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

function itemsFor(db: Db, user: User, rows: Notification[]) {
  const entryIds = refIds(rows, 'journal')
  const entries = new Map(entryIds.length
    ? db.select({ id: journalEntries.id, title: journalEntries.title, date: journalEntries.date })
        .from(journalEntries)
        .where(inArray(journalEntries.id, entryIds))
        .all()
        .map(entry => [entry.id, entry])
    : [])
  const pingIds = refIds(rows, 'ping')
  const pingsById = new Map(pingIds.length
    ? db.select({
        id: pings.id,
        tripId: pings.tripId,
        place: pings.place,
        note: pings.note,
        visibility: pings.visibility,
      })
        .from(pings)
        .where(inArray(pings.id, pingIds))
        .all()
        .map(ping => [ping.id, ping])
    : [])
  const destinationIds = refIds(rows, 'destination')
  const destinationsById = new Map(destinationIds.length
    ? db.select({ id: destinations.id, name: destinations.name })
        .from(destinations)
        .where(inArray(destinations.id, destinationIds))
        .all()
        .map(destination => [destination.id, destination])
    : [])

  // A ping can have moved to another trip since, so its current trip is the one that counts
  const tripIds = new Set<number>()
  for (const { tripId } of [
    ...rows,
    ...pingsById.values(),
  ]) {
    if (tripId !== null)
      tripIds.add(tripId)
  }
  const tripsById = new Map(tripIds.size
    ? db.select({
        id: trips.id,
        slug: trips.slug,
        title: trips.title,
        visibility: trips.visibility,
      })
        .from(trips)
        .where(inArray(trips.id, [...tripIds]))
        .all()
        .map(trip => [trip.id, trip])
    : [])

  const visible = visibleVisibilities(user)
  const items: Item[] = []
  const stale: number[] = []
  for (const row of rows) {
    if (row.kind === 'ping') {
      const ping = pingsById.get(row.refId ?? -1)
      const trip = ping?.tripId
        ? tripsById.get(ping.tripId) ?? null
        : null
      // The ping got deleted or hidden since
      if (!ping || !pingVisibleTo(user, { visibility: ping.visibility, tripVisibility: trip?.visibility ?? null })) {
        stale.push(row.id)
      }
      else {
        items.push({
          row,
          trip,
          entry: null,
          ping,
          destination: null,
        })
      }
      continue
    }

    const trip = row.tripId === null
      ? undefined
      : tripsById.get(row.tripId)
    const entry = row.kind === 'journal'
      ? entries.get(row.refId ?? -1) ?? null
      : null
    const destination = row.kind === 'destination'
      ? destinationsById.get(row.refId ?? -1) ?? null
      : null
    // The trip went private or the entry or destination got deleted since
    if (!trip || !visible.includes(trip.visibility) || (row.kind === 'journal' && !entry) || (row.kind === 'destination' && !destination)) {
      stale.push(row.id)
    }
    else {
      items.push({
        row,
        trip,
        entry,
        ping: null,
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
    const rows = db.select({ row: notifications, user: users })
      .from(notifications)
      .innerJoin(users, eq(users.id, notifications.userId))
      .where(pending)
      .orderBy(asc(notifications.id))
      .all()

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
        const { items, stale } = itemsFor(db, user, userRows)
        if (stale.length)
          db.delete(notifications).where(inArray(notifications.id, stale)).run()
        if (!items.length)
          continue

        const ids = items.map(item => item.row.id)
        let error: { message: string } | null
        try {
          ({ error } = await send(digest(user, items, `${ORIGIN}/unsubscribe/${unsubscribeToken(db, user.id)}`)))
        }
        catch (thrown) {
          error = {
            message: thrown instanceof Error
              ? thrown.message
              : String(thrown),
          }
        }

        if (!error) {
          db.update(notifications).set({
            sentAt: new Date().toISOString(),
          }).where(inArray(notifications.id, ids)).run()
          sent++
          continue
        }

        failed++
        db.transaction((tx) => {
          for (const { row } of items) {
            const attempts = row.attempts + 1
            const givingUp = attempts >= MAX_ATTEMPTS
            tx.update(notifications)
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
              .run()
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
