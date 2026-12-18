import type { PhotoExif } from '../../exif.ts'
import { sql } from 'drizzle-orm'
import { index, integer, real, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core'
import { INK_NAMES, MODES, STAMP_SHAPES } from '../../look.ts'
import { SPACE_STATES } from '../../spaces.ts'
import { MEMBER_KINDS, PHOTO_VISIBILITIES, VISIBILITIES } from '../../visibility.ts'

const now = sql`(strftime('%Y-%m-%dT%H:%M:%fZ','now'))`

export const users = sqliteTable('users', {
  id: integer().primaryKey({ autoIncrement: true }),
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
  // Kept readable, unlike the other tokens: it goes into every postcard, and all it can do is stop them
  unsubscribeToken: text(),
  // When the owner last set the passport photo, null for none
  portraitAt: text(),
  // When a guest read the letter that says what this site is, so it doesn't open for them again
  letterReadAt: text(),
  // Their space is at /@handle. Null for anyone without one, and for me: my space is the site itself
  handle: text(),
  // Asked for a space, have one, or had it taken away. Null for never having had one
  space: text({
    enum: SPACE_STATES,
  }),
  // How many bytes of storage their space may fill, set by me. Null is SPACE_STORAGE_LIMIT
  storageLimit: integer(),
  // Who sees where this space's owner lives. Null is their guests
  homesVisibility: text({
    enum: VISIBILITIES,
  }),
  // The widest any of their Someday places may show, whatever the place says. Null is everyone
  somedayVisibility: text({
    enum: VISIBILITIES,
  }),
  // When they made the account themselves while sign-ups were open. Null for one that came from an invite, a request I
  // let through or OWNER_EMAIL
  signedUpAt: text(),
}, table => [
  // An index and not a column constraint. SQLite can only add that by rebuilding the table, and dropping users cascades into everything that points at it
  uniqueIndex('users_unsubscribe_token_idx').on(table.unsubscribeToken),
  uniqueIndex('users_handle_idx').on(table.handle),
])

// The tables with an ownerId are the roots: whoever it names owns the row and everything that hangs off it. In SQLite
// the column was added to tables that already had rows, which can't take a NOT NULL without a rebuild, and a rebuild
// drops the table and cascades into everything pointing at it. So the database lets a null through here and the
// types don't, and a null owner is nobody's: the policy never matches it. trips was rebuilt later to take slugs per
// owner, behind the guard in migrate.ts, and kept the null so a database with no owner yet still migrates
export const trips = sqliteTable('trips', {
  id: integer().primaryKey({ autoIncrement: true }),
  ownerId: integer().notNull().references(() => users.id),
  slug: text().notNull(),
  title: text().notNull(),
  summary: text(),
  startDate: text().notNull(),
  endDate: text(),
  visibility: text({
    enum: VISIBILITIES,
  }).notNull().default('guests'),
  // Both null until I pick them, and tripLook fills the gap from the id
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

export const stops = sqliteTable('stops', {
  id: integer().primaryKey({ autoIncrement: true }),
  tripId: integer().notNull().references(() => trips.id, { onDelete: 'cascade' }),
  position: integer().notNull(),
  name: text().notNull(),
  country: text(),
  lat: real(),
  lng: real(),
  arriveOn: text(),
  departOn: text(),
  // The leg that got me here, when it went differently from the trip's mode
  arrivedBy: text({ enum: MODES }),
  // Somewhere the trip ran from rather than went to, like the week at my parents' around it. No number on the map
  base: integer({ mode: 'boolean' }).notNull().default(false),
  // A few hours somewhere on the way between two stays. A small pin with no number, and no card of its own
  stopover: integer({ mode: 'boolean' }).notNull().default(false),
  note: text(),
}, table => [
  index('stops_trip_position_idx').on(table.tripId, table.position),
])

export const dayTrips = sqliteTable('day_trips', {
  id: integer().primaryKey({ autoIncrement: true }),
  stopId: integer().notNull().references(() => stops.id, { onDelete: 'cascade' }),
  position: integer().notNull(),
  title: text().notNull(),
  date: text(),
  note: text(),
  mode: text({ enum: MODES }),
  // The loop out from the base through the pins and back along the roads or trails, [lng, lat] each and simplified.
  // Empty when it isn't routed, which then draws straight from pin to pin
  path: text({ mode: 'json' }).$type<[number, number][]>(),
  createdAt: text().notNull().default(now),
}, table => [
  index('day_trips_stop_position_idx').on(table.stopId, table.position),
])

export const dayTripPins = sqliteTable('day_trip_pins', {
  id: integer().primaryKey({ autoIncrement: true }),
  dayTripId: integer().notNull().references(() => dayTrips.id, { onDelete: 'cascade' }),
  position: integer().notNull(),
  name: text().notNull(),
  lat: real().notNull(),
  lng: real().notNull(),
  note: text(),
}, table => [
  index('day_trip_pins_day_trip_position_idx').on(table.dayTripId, table.position),
])

// How I actually travelled, leg by leg, where a straight line won't do. Out is from home to the first stop, back is
// from the last stop home, arrive is the way into one stop, and day is a step of a day trip. A stretch with legs is
// drawn as them instead
export const legs = sqliteTable('legs', {
  id: integer().primaryKey({ autoIncrement: true }),
  tripId: integer().notNull().references(() => trips.id, { onDelete: 'cascade' }),
  segment: text({
    enum: ['out', 'arrive', 'back', 'day'],
  }).notNull(),
  // The stop an arrive leg leads into. Empty for out and back
  stopId: integer().references(() => stops.id, { onDelete: 'cascade' }),
  // The day trip a day leg is a step of. Empty for the rest
  dayTripId: integer().references(() => dayTrips.id, { onDelete: 'cascade' }),
  position: integer().notNull(),
  fromName: text().notNull(),
  fromLat: real().notNull(),
  fromLng: real().notNull(),
  toName: text().notNull(),
  toLat: real().notNull(),
  toLng: real().notNull(),
  mode: text({ enum: MODES }),
  date: text(),
  // A flight number, a train, whatever names the leg
  label: text(),
  // Points I dragged the route through on the map, [lng, lat] each, in order from the start
  via: text({ mode: 'json' }).$type<[number, number][]>(),
  // The way along the roads from the start through the via points to the end, [lng, lat] each and simplified. Empty
  // for anything that isn't routed, which then draws straight between its ends
  path: text({ mode: 'json' }).$type<[number, number][]>(),
  // The path is a track I recorded rather than one the routing service found, so nothing routes over it while the
  // leg's ends stay put
  recorded: integer({ mode: 'boolean' }).notNull().default(false),
  // How far I climbed, in metres, when the track has heights
  ascent: real(),
  createdAt: text().notNull().default(now),
}, table => [
  index('legs_trip_segment_idx').on(table.tripId, table.segment, table.position),
])

export const journalEntries = sqliteTable('journal_entries', {
  id: integer().primaryKey({ autoIncrement: true }),
  tripId: integer().notNull().references(() => trips.id, { onDelete: 'cascade' }),
  stopId: integer().references(() => stops.id, { onDelete: 'set null' }),
  date: text().notNull(),
  title: text(),
  body: text().notNull(),
  // Who wrote it. Null is the trip's owner, which is everything from before anyone else could add to a trip
  addedBy: integer().references(() => users.id, { onDelete: 'set null' }),
  createdAt: text().notNull().default(now),
  updatedAt: text().notNull().default(now),
}, table => [
  index('journal_entries_trip_date_idx').on(table.tripId, table.date),
])

export const photos = sqliteTable('photos', {
  id: integer().primaryKey({ autoIncrement: true }),
  tripId: integer().notNull().references(() => trips.id, { onDelete: 'cascade' }),
  stopId: integer().references(() => stops.id, { onDelete: 'set null' }),
  // The journal entry it belongs with, shown on that entry's postcard
  entryId: integer().references(() => journalEntries.id, { onDelete: 'set null' }),
  position: integer().notNull(),
  caption: text(),
  width: integer().notNull(),
  height: integer().notNull(),
  takenAt: text(),
  // Camera, settings, place and file, as the uploaded file had them
  exif: text({ mode: 'json' }).$type<PhotoExif>(),
  // Its large image is a JPEG carrying the photo's gain map, so a screen that can shows it in HDR. Otherwise WebP
  hdr: integer({ mode: 'boolean' }).notNull().default(false),
  // What its copies in storage weigh, large and thumb together, in bytes. Null for a photo from before that was
  // counted, until weighPhotos fills it in at boot. Null counts as nothing against its space
  bytes: integer(),
  // Who the photo is held back to, on top of what its trip allows. Null shows it to everyone who can see the trip
  visibility: text({
    enum: PHOTO_VISIBILITIES,
  }),
  // Who put it up, null for the trip's owner like an entry's
  addedBy: integer().references(() => users.id, { onDelete: 'set null' }),
  createdAt: text().notNull().default(now),
}, table => [
  index('photos_trip_position_idx').on(table.tripId, table.position),
])

export const destinations = sqliteTable('destinations', {
  id: integer().primaryKey({ autoIncrement: true }),
  ownerId: integer().notNull().references(() => users.id),
  name: text().notNull(),
  country: text(),
  lat: real(),
  lng: real(),
  note: text(),
  visibility: text({
    enum: VISIBILITIES,
  }).notNull().default('public'),
  // Set once I've planned a trip there
  tripId: integer().references(() => trips.id, { onDelete: 'set null' }),
  createdAt: text().notNull().default(now),
  updatedAt: text().notNull().default(now),
}, table => [
  index('destinations_owner_idx').on(table.ownerId),
])

// Where I live, one row per move. The one with the latest since that isn't in the future is home
export const homes = sqliteTable('homes', {
  id: integer().primaryKey({ autoIncrement: true }),
  ownerId: integer().notNull().references(() => users.id),
  name: text().notNull(),
  country: text(),
  lat: real(),
  lng: real(),
  since: text().notNull(),
  createdAt: text().notNull().default(now),
}, table => [
  index('homes_since_idx').on(table.since),
  index('homes_owner_idx').on(table.ownerId),
])

// Someone I've let in. A guest is always somebody's guest, and sees what that one person shares with guests
export const guests = sqliteTable('guests', {
  id: integer().primaryKey({ autoIncrement: true }),
  ownerId: integer().notNull().references(() => users.id, { onDelete: 'cascade' }),
  guestId: integer().notNull().references(() => users.id, { onDelete: 'cascade' }),
  createdAt: text().notNull().default(now),
}, table => [
  uniqueIndex('guests_owner_guest_idx').on(table.ownerId, table.guestId),
  index('guests_guest_idx').on(table.guestId),
])

// Someone put on a trip by its owner. A companion was there, and sees the trip and is named on it whatever its
// visibility. An editor may also add to it. Only ever one of the owner's guests, so showing a guest out takes these too
export const tripMembers = sqliteTable('trip_members', {
  id: integer().primaryKey({ autoIncrement: true }),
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

export const sessions = sqliteTable('sessions', {
  id: integer().primaryKey({ autoIncrement: true }),
  tokenHash: text().notNull().unique(),
  userId: integer().notNull().references(() => users.id, { onDelete: 'cascade' }),
  createdAt: text().notNull().default(now),
  expiresAt: text().notNull(),
  lastSeenAt: text().notNull().default(now),
})

export const loginTokens = sqliteTable('login_tokens', {
  id: integer().primaryKey({ autoIncrement: true }),
  tokenHash: text().notNull().unique(),
  email: text().notNull(),
  // A link sent to an address with no account, which makes the account when it's used. Never when it was asked for,
  // so an address someone only typed in leaves nothing behind
  signUp: integer({ mode: 'boolean' }).notNull().default(false),
  expiresAt: text().notNull(),
  usedAt: text(),
  createdAt: text().notNull().default(now),
})

export const invites = sqliteTable('invites', {
  id: integer().primaryKey({ autoIncrement: true }),
  tokenHash: text().notNull().unique(),
  note: text(),
  // Set when I sent it to an address myself. The link then lets that address in without asking who's there
  email: text(),
  createdBy: integer().notNull().references(() => users.id),
  createdAt: text().notNull().default(now),
  expiresAt: text(),
  usedAt: text(),
  usedBy: integer().references(() => users.id),
})

export const apiKeys = sqliteTable('api_keys', {
  id: integer().primaryKey({ autoIncrement: true }),
  userId: integer().notNull().references(() => users.id, { onDelete: 'cascade' }),
  name: text().notNull(),
  tokenHash: text().notNull().unique(),
  createdAt: text().notNull().default(now),
  lastUsedAt: text(),
  revokedAt: text(),
})

export const accessRequests = sqliteTable('access_requests', {
  id: integer().primaryKey({ autoIncrement: true }),
  // Whose door they knocked on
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

export const subscriptions = sqliteTable('subscriptions', {
  id: integer().primaryKey({ autoIncrement: true }),
  userId: integer().notNull().references(() => users.id, { onDelete: 'cascade' }),
  // Null here and on destinationId follows every trip in the space spaceId names. SQLite lets more than one null
  // through the unique index so the code keeps it to one
  tripId: integer().references(() => trips.id, { onDelete: 'cascade' }),
  // Set on its own for a Someday place
  destinationId: integer().references(() => destinations.id, { onDelete: 'cascade' }),
  // Whose space a follow of everything is in, theirs or mine, by the owner's user id. Null on any other follow
  spaceId: integer().references(() => users.id, { onDelete: 'cascade' }),
  createdAt: text().notNull().default(now),
}, table => [
  uniqueIndex('subscriptions_user_trip_idx').on(table.userId, table.tripId),
  uniqueIndex('subscriptions_user_destination_idx').on(table.userId, table.destinationId),
])

// A place a guest would like me to go. Mine to take up as a Someday place or to let pass
export const suggestions = sqliteTable('suggestions', {
  id: integer().primaryKey({ autoIncrement: true }),
  // Who it was put to. userId is who put it forward
  ownerId: integer().notNull().references(() => users.id, { onDelete: 'cascade' }),
  userId: integer().notNull().references(() => users.id, { onDelete: 'cascade' }),
  place: text().notNull(),
  // They'd want to come along
  together: integer({ mode: 'boolean' }).notNull().default(false),
  status: text({
    enum: ['pending', 'accepted', 'declined'],
  }).notNull().default('pending'),
  // The Someday place it became
  destinationId: integer().references(() => destinations.id, { onDelete: 'set null' }),
  createdAt: text().notNull().default(now),
  decidedAt: text(),
}, table => [
  index('suggestions_user_idx').on(table.userId),
  index('suggestions_owner_idx').on(table.ownerId),
])

export const notifications = sqliteTable('notifications', {
  id: integer().primaryKey({ autoIncrement: true }),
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
  // A destination row carries the planned trip here, null while it has none, and the destination in refId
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

// Settings for the whole site that I change from the admin rather than the environment. Only ever the one row, id 1,
// and a missing row reads as every setting at its default
export const siteSettings = sqliteTable('site_settings', {
  id: integer().primaryKey().default(1),
  // Anyone may make an account by signing in with their email. Only counts while spaces are on
  signUps: integer({ mode: 'boolean' }).notNull().default(false),
})

export type Trip = typeof trips.$inferSelect
export type NewTrip = typeof trips.$inferInsert
export type Stop = typeof stops.$inferSelect
export type NewStop = typeof stops.$inferInsert
export type Leg = typeof legs.$inferSelect
export type DayTrip = typeof dayTrips.$inferSelect
export type DayTripPin = typeof dayTripPins.$inferSelect
export type JournalEntry = typeof journalEntries.$inferSelect
export type NewJournalEntry = typeof journalEntries.$inferInsert
export type Photo = typeof photos.$inferSelect
export type Destination = typeof destinations.$inferSelect
export type Home = typeof homes.$inferSelect
export type User = typeof users.$inferSelect
export type Guest = typeof guests.$inferSelect
export type TripMember = typeof tripMembers.$inferSelect
export type Session = typeof sessions.$inferSelect
export type Invite = typeof invites.$inferSelect
export type ApiKey = typeof apiKeys.$inferSelect
export type AccessRequest = typeof accessRequests.$inferSelect
export type Subscription = typeof subscriptions.$inferSelect
export type Suggestion = typeof suggestions.$inferSelect
export type Notification = typeof notifications.$inferSelect
