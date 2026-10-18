import type { Db } from './db/client.ts'
import type { Notification, Trip, User } from './db/schema.ts'
import type { Email } from './email.ts'
import { ORIGIN } from '$app/env/private'
import { and, asc, eq, inArray, isNull, lt, ne, or } from 'drizzle-orm'
import { createT, DEFAULT_LOCALE, formatDate } from '#lib/i18n/index.ts'
import { journalEntries, notifications, subscriptions, trips, users } from './db/schema.ts'
import { sendEmail } from './email.ts'
import { visibleVisibilities } from './visibility.ts'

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

export function recipientsFor(db: Pick<Db, 'select' | 'selectDistinct'>, tripId: number): User[] {
  const trip = db.select({ visibility: trips.visibility }).from(trips).where(eq(trips.id, tripId)).get()
  if (!trip)
    return []

  const followers = db.selectDistinct({ user: users })
    .from(subscriptions)
    .innerJoin(users, eq(users.id, subscriptions.userId))
    .where(and(
      or(eq(subscriptions.tripId, tripId), isNull(subscriptions.tripId)),
      ne(users.role, 'owner'),
    ))
    .orderBy(asc(users.id))
    .all()
    .map(row => row.user)

  return followers.filter(user => visibleVisibilities(user).includes(trip.visibility))
}

// Unsent rows that still get retried, the ones that gave up stay unsent for admin to see
const pending = and(isNull(notifications.sentAt), lt(notifications.attempts, MAX_ATTEMPTS))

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

export function notifyTripPublished(db: Db, trip: Pick<Trip, 'id' | 'visibility'>) {
  if (trip.visibility === 'private')
    return 0
  return enqueue(db, { kind: 'trip', tripId: trip.id })
}

interface Item {
  row: Notification
  trip: Pick<Trip, 'id' | 'slug' | 'title' | 'visibility'>
  entry: { title: string | null, date: string } | null
}

const KIND_ORDER: Record<Notification['kind'], number> = {
  trip: 0,
  journal: 1,
  photos: 2,
  ping: 3,
}

function digest(user: User, items: Item[]): Email {
  const locale = user.locale ?? DEFAULT_LOCALE
  const t = createT(locale)
  const byTrip = new Map<number, Item[]>()
  for (const item of items) {
    byTrip.set(item.trip.id, [
      ...byTrip.get(item.trip.id) ?? [],
      item,
    ])
  }

  const sections = [
    ...byTrip.values(),
  ].map((group) => {
    const { trip } = group[0]
    const lines = group
      .toSorted((a, b) => KIND_ORDER[a.row.kind] - KIND_ORDER[b.row.kind] || a.row.id - b.row.id)
      .map(({ row, entry }) => {
        if (row.kind === 'trip')
          return t('email.digest.trip', { title: trip.title })
        if (row.kind === 'journal')
          return t('email.digest.journal', { title: entry!.title ?? formatDate(locale, entry!.date) })
        return row.count === 1
          ? t('email.digest.photo')
          : t('email.digest.photos', { count: row.count })
      })
    return [
      trip.title,
      ...lines.map(line => `- ${line}`),
      `${ORIGIN}/trips/${trip.slug}`,
    ].join('\n')
  })

  return {
    to: user.email,
    subject: t('email.digest.subject'),
    text: t('email.digest.body', {
      items: sections.join('\n\n'),
      link: `${ORIGIN}/me`,
    }),
  }
}

function itemsFor(db: Db, user: User, rows: Notification[]) {
  const tripRows = db.select({
    id: trips.id,
    slug: trips.slug,
    title: trips.title,
    visibility: trips.visibility,
  })
    .from(trips)
    .where(inArray(trips.id, [
      ...new Set(rows.map(row => row.tripId)),
    ]))
    .all()
  const tripsById = new Map(tripRows.map(trip => [trip.id, trip]))
  const entryIds = rows.flatMap(row => row.kind === 'journal' && row.refId !== null
    ? [row.refId]
    : [])
  const entries = new Map(entryIds.length
    ? db.select({ id: journalEntries.id, title: journalEntries.title, date: journalEntries.date })
        .from(journalEntries)
        .where(inArray(journalEntries.id, entryIds))
        .all()
        .map(entry => [entry.id, entry])
    : [])

  const visible = visibleVisibilities(user)
  const items: Item[] = []
  const stale: number[] = []
  for (const row of rows) {
    const trip = tripsById.get(row.tripId)
    const entry = row.kind === 'journal'
      ? entries.get(row.refId ?? -1) ?? null
      : null
    // The trip went private or the entry got deleted since
    if (!trip || !visible.includes(trip.visibility) || (row.kind === 'journal' && !entry))
      stale.push(row.id)
    else
      items.push({ row, trip, entry })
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
      .where(and(pending, ne(notifications.kind, 'ping')))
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
          ({ error } = await send(digest(user, items)))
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

export function startTicker(db: Db) {
  let running = false
  const timer = setInterval(async () => {
    if (running)
      return
    running = true
    try {
      await processOutbox(db, sendEmail)
    }
    finally {
      running = false
    }
  }, TICK_MS)
  timer.unref()
  return timer
}
