import type { PhotoExif } from '../../exif.ts'
import { sql } from 'drizzle-orm'
import { bigint, boolean, doublePrecision, index, integer, json, pgTable, text, uniqueIndex } from 'drizzle-orm/pg-core'
import { INK_NAMES, MODES, STAMP_SHAPES } from '../../look.ts'
import { SPACE_STATES } from '../../spaces.ts'
import { MEMBER_KINDS, PHOTO_VISIBILITIES, VISIBILITIES } from '../../visibility.ts'

// The Postgres copy of schema.sqlite.ts, table for table and column for column. The notes on what each column means
// live there. schema.test.ts fails when the two drift apart

// Same text the SQLite default writes, so timestamps compare and sort the same on both. statement_timestamp and not
// now, which would stamp every row in a transaction with the moment it began
const now = sql`(to_char(statement_timestamp() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'))`

const id = () => integer().primaryKey().generatedByDefaultAsIdentity()

export const users = pgTable('users', {
  id: id(),
  email: text().notNull().unique(),
  name: text(),
  role: text({
    enum: ['owner', 'guest'],
  }).notNull().default('guest'),
  createdAt: text().notNull().default(now),
  lastLoginAt: text(),
  locale: text({
    enum: ['en', 'de'],
  }),
  unsubscribeToken: text(),
  portraitAt: text(),
  letterReadAt: text(),
  handle: text(),
  space: text({
    enum: SPACE_STATES,
  }),
  // Past what an integer holds once it's more than 2 GB
  storageLimit: bigint({ mode: 'number' }),
  homesVisibility: text({
    enum: VISIBILITIES,
  }),
  somedayVisibility: text({
    enum: VISIBILITIES,
  }),
  signedUpAt: text(),
}, table => [
  uniqueIndex('users_unsubscribe_token_idx').on(table.unsubscribeToken),
  uniqueIndex('users_handle_idx').on(table.handle),
])

export const trips = pgTable('trips', {
  id: id(),
  ownerId: integer().notNull().references(() => users.id),
  slug: text().notNull(),
  title: text().notNull(),
  summary: text(),
  startDate: text().notNull(),
  endDate: text(),
  visibility: text({
    enum: VISIBILITIES,
  }).notNull().default('guests'),
  ink: text({ enum: INK_NAMES }),
  stamp: text({ enum: STAMP_SHAPES }),
  mode: text({ enum: MODES }),
  createdAt: text().notNull().default(now),
  updatedAt: text().notNull().default(now),
}, table => [
  index('trips_owner_idx').on(table.ownerId),
  // A slug is one owner's, so /trips/porto-2026 and /@sam/trips/porto-2026 can both be there
  uniqueIndex('trips_owner_slug_idx').on(table.ownerId, table.slug),
])

export const stops = pgTable('stops', {
  id: id(),
  tripId: integer().notNull().references(() => trips.id, { onDelete: 'cascade' }),
  position: integer().notNull(),
  name: text().notNull(),
  country: text(),
  lat: doublePrecision(),
  lng: doublePrecision(),
  arriveOn: text(),
  departOn: text(),
  arrivedBy: text({ enum: MODES }),
  base: boolean().notNull().default(false),
  stopover: boolean().notNull().default(false),
  note: text(),
}, table => [
  index('stops_trip_position_idx').on(table.tripId, table.position),
])

export const dayTrips = pgTable('day_trips', {
  id: id(),
  stopId: integer().notNull().references(() => stops.id, { onDelete: 'cascade' }),
  position: integer().notNull(),
  title: text().notNull(),
  date: text(),
  note: text(),
  mode: text({ enum: MODES }),
  path: json().$type<[number, number][]>(),
  createdAt: text().notNull().default(now),
}, table => [
  index('day_trips_stop_position_idx').on(table.stopId, table.position),
])

export const dayTripPins = pgTable('day_trip_pins', {
  id: id(),
  dayTripId: integer().notNull().references(() => dayTrips.id, { onDelete: 'cascade' }),
  position: integer().notNull(),
  name: text().notNull(),
  lat: doublePrecision().notNull(),
  lng: doublePrecision().notNull(),
  note: text(),
}, table => [
  index('day_trip_pins_day_trip_position_idx').on(table.dayTripId, table.position),
])

export const legs = pgTable('legs', {
  id: id(),
  tripId: integer().notNull().references(() => trips.id, { onDelete: 'cascade' }),
  segment: text({
    enum: ['out', 'arrive', 'back', 'day'],
  }).notNull(),
  stopId: integer().references(() => stops.id, { onDelete: 'cascade' }),
  dayTripId: integer().references(() => dayTrips.id, { onDelete: 'cascade' }),
  position: integer().notNull(),
  fromName: text().notNull(),
  fromLat: doublePrecision().notNull(),
  fromLng: doublePrecision().notNull(),
  toName: text().notNull(),
  toLat: doublePrecision().notNull(),
  toLng: doublePrecision().notNull(),
  mode: text({ enum: MODES }),
  date: text(),
  label: text(),
  via: json().$type<[number, number][]>(),
  path: json().$type<[number, number][]>(),
  recorded: boolean().notNull().default(false),
  ascent: doublePrecision(),
  createdAt: text().notNull().default(now),
}, table => [
  index('legs_trip_segment_idx').on(table.tripId, table.segment, table.position),
])

export const journalEntries = pgTable('journal_entries', {
  id: id(),
  tripId: integer().notNull().references(() => trips.id, { onDelete: 'cascade' }),
  stopId: integer().references(() => stops.id, { onDelete: 'set null' }),
  date: text().notNull(),
  title: text(),
  body: text().notNull(),
  addedBy: integer().references(() => users.id, { onDelete: 'set null' }),
  createdAt: text().notNull().default(now),
  updatedAt: text().notNull().default(now),
}, table => [
  index('journal_entries_trip_date_idx').on(table.tripId, table.date),
])

export const photos = pgTable('photos', {
  id: id(),
  tripId: integer().notNull().references(() => trips.id, { onDelete: 'cascade' }),
  stopId: integer().references(() => stops.id, { onDelete: 'set null' }),
  entryId: integer().references(() => journalEntries.id, { onDelete: 'set null' }),
  position: integer().notNull(),
  caption: text(),
  width: integer().notNull(),
  height: integer().notNull(),
  takenAt: text(),
  exif: json().$type<PhotoExif>(),
  hdr: boolean().notNull().default(false),
  bytes: integer(),
  visibility: text({
    enum: PHOTO_VISIBILITIES,
  }),
  addedBy: integer().references(() => users.id, { onDelete: 'set null' }),
  createdAt: text().notNull().default(now),
}, table => [
  index('photos_trip_position_idx').on(table.tripId, table.position),
])

export const destinations = pgTable('destinations', {
  id: id(),
  ownerId: integer().notNull().references(() => users.id),
  name: text().notNull(),
  country: text(),
  lat: doublePrecision(),
  lng: doublePrecision(),
  note: text(),
  visibility: text({
    enum: VISIBILITIES,
  }).notNull().default('public'),
  tripId: integer().references(() => trips.id, { onDelete: 'set null' }),
  createdAt: text().notNull().default(now),
  updatedAt: text().notNull().default(now),
}, table => [
  index('destinations_owner_idx').on(table.ownerId),
])

export const homes = pgTable('homes', {
  id: id(),
  ownerId: integer().notNull().references(() => users.id),
  name: text().notNull(),
  country: text(),
  lat: doublePrecision(),
  lng: doublePrecision(),
  since: text().notNull(),
  createdAt: text().notNull().default(now),
}, table => [
  index('homes_since_idx').on(table.since),
  index('homes_owner_idx').on(table.ownerId),
])

export const guests = pgTable('guests', {
  id: id(),
  ownerId: integer().notNull().references(() => users.id, { onDelete: 'cascade' }),
  guestId: integer().notNull().references(() => users.id, { onDelete: 'cascade' }),
  createdAt: text().notNull().default(now),
}, table => [
  uniqueIndex('guests_owner_guest_idx').on(table.ownerId, table.guestId),
  index('guests_guest_idx').on(table.guestId),
])

export const tripMembers = pgTable('trip_members', {
  id: id(),
  tripId: integer().notNull().references(() => trips.id, { onDelete: 'cascade' }),
  userId: integer().notNull().references(() => users.id, { onDelete: 'cascade' }),
  kind: text({
    enum: MEMBER_KINDS,
  }).notNull().default('companion'),
  createdAt: text().notNull().default(now),
}, table => [
  uniqueIndex('trip_members_trip_user_idx').on(table.tripId, table.userId),
  index('trip_members_user_idx').on(table.userId),
])

export const sessions = pgTable('sessions', {
  id: id(),
  tokenHash: text().notNull().unique(),
  userId: integer().notNull().references(() => users.id, { onDelete: 'cascade' }),
  createdAt: text().notNull().default(now),
  expiresAt: text().notNull(),
  lastSeenAt: text().notNull().default(now),
})

export const loginTokens = pgTable('login_tokens', {
  id: id(),
  tokenHash: text().notNull().unique(),
  email: text().notNull(),
  signUp: boolean().notNull().default(false),
  expiresAt: text().notNull(),
  usedAt: text(),
  createdAt: text().notNull().default(now),
})

export const invites = pgTable('invites', {
  id: id(),
  tokenHash: text().notNull().unique(),
  note: text(),
  email: text(),
  createdBy: integer().notNull().references(() => users.id),
  createdAt: text().notNull().default(now),
  expiresAt: text(),
  usedAt: text(),
  usedBy: integer().references(() => users.id),
})

export const apiKeys = pgTable('api_keys', {
  id: id(),
  userId: integer().notNull().references(() => users.id, { onDelete: 'cascade' }),
  name: text().notNull(),
  tokenHash: text().notNull().unique(),
  createdAt: text().notNull().default(now),
  lastUsedAt: text(),
  revokedAt: text(),
})

export const accessRequests = pgTable('access_requests', {
  id: id(),
  ownerId: integer().notNull().references(() => users.id, { onDelete: 'cascade' }),
  email: text().notNull(),
  message: text(),
  status: text({
    enum: ['pending', 'approved', 'denied'],
  }).notNull().default('pending'),
  createdAt: text().notNull().default(now),
  decidedAt: text(),
}, table => [
  uniqueIndex('access_requests_owner_email_idx').on(table.ownerId, table.email),
])

export const subscriptions = pgTable('subscriptions', {
  id: id(),
  userId: integer().notNull().references(() => users.id, { onDelete: 'cascade' }),
  tripId: integer().references(() => trips.id, { onDelete: 'cascade' }),
  destinationId: integer().references(() => destinations.id, { onDelete: 'cascade' }),
  spaceId: integer().references(() => users.id, { onDelete: 'cascade' }),
  createdAt: text().notNull().default(now),
}, table => [
  uniqueIndex('subscriptions_user_trip_idx').on(table.userId, table.tripId),
  uniqueIndex('subscriptions_user_destination_idx').on(table.userId, table.destinationId),
])

export const suggestions = pgTable('suggestions', {
  id: id(),
  ownerId: integer().notNull().references(() => users.id, { onDelete: 'cascade' }),
  userId: integer().notNull().references(() => users.id, { onDelete: 'cascade' }),
  place: text().notNull(),
  together: boolean().notNull().default(false),
  status: text({
    enum: ['pending', 'accepted', 'declined'],
  }).notNull().default('pending'),
  destinationId: integer().references(() => destinations.id, { onDelete: 'set null' }),
  createdAt: text().notNull().default(now),
  decidedAt: text(),
}, table => [
  index('suggestions_user_idx').on(table.userId),
  index('suggestions_owner_idx').on(table.ownerId),
])

export const notifications = pgTable('notifications', {
  id: id(),
  userId: integer().notNull().references(() => users.id, { onDelete: 'cascade' }),
  kind: text({
    enum: [
      'trip',
      'journal',
      'photos',
      'destination',
      'tagged',
    ],
  }).notNull(),
  tripId: integer().references(() => trips.id, { onDelete: 'cascade' }),
  refId: integer(),
  count: integer().notNull().default(1),
  createdAt: text().notNull().default(now),
  sentAt: text(),
  attempts: integer().notNull().default(0),
  lastError: text(),
  nextAttemptAt: text(),
}, table => [
  index('notifications_user_sent_idx').on(table.userId, table.sentAt),
  index('notifications_sent_next_idx').on(table.sentAt, table.nextAttemptAt),
])

export const siteSettings = pgTable('site_settings', {
  id: integer().primaryKey().default(1),
  signUps: boolean().notNull().default(false),
})
