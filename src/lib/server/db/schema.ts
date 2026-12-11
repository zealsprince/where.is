/* eslint-disable import/no-mutable-exports -- the tables are rebound once, when the database opens */
import type { PgTable } from 'drizzle-orm/pg-core'
import { alias as pgAlias } from 'drizzle-orm/pg-core'
import { alias as sqliteAlias } from 'drizzle-orm/sqlite-core'
import * as pg from './schema.pg.ts'
import * as sqlite from './schema.sqlite.ts'

// The tables the rest of the app imports. They're typed as the Postgres ones, whose query builders only offer what
// both backends can run, and point at whichever dialect the open database speaks. Nothing may read a table at module
// load, before the database has opened: that would hold on to the placeholder, which throws

export type Dialect = 'sqlite' | 'pg'

type Tables = typeof pg

let dialect: Dialect | undefined

function unopened<T extends object>(name: string): T {
  return new Proxy({} as T, {
    get() {
      throw new Error(`The ${name} table was used before the database opened`)
    },
  })
}

export let trips = unopened<Tables['trips']>('trips')
export let stops = unopened<Tables['stops']>('stops')
export let legs = unopened<Tables['legs']>('legs')
export let dayTrips = unopened<Tables['dayTrips']>('dayTrips')
export let dayTripPins = unopened<Tables['dayTripPins']>('dayTripPins')
export let journalEntries = unopened<Tables['journalEntries']>('journalEntries')
export let photos = unopened<Tables['photos']>('photos')
export let destinations = unopened<Tables['destinations']>('destinations')
export let homes = unopened<Tables['homes']>('homes')
export let users = unopened<Tables['users']>('users')
export let guests = unopened<Tables['guests']>('guests')
export let tripMembers = unopened<Tables['tripMembers']>('tripMembers')
export let sessions = unopened<Tables['sessions']>('sessions')
export let loginTokens = unopened<Tables['loginTokens']>('loginTokens')
export let invites = unopened<Tables['invites']>('invites')
export let apiKeys = unopened<Tables['apiKeys']>('apiKeys')
export let accessRequests = unopened<Tables['accessRequests']>('accessRequests')
export let subscriptions = unopened<Tables['subscriptions']>('subscriptions')
export let suggestions = unopened<Tables['suggestions']>('suggestions')
export let notifications = unopened<Tables['notifications']>('notifications')
export let siteSettings = unopened<Tables['siteSettings']>('siteSettings')

// One process talks to one database, so a second dialect means two backends got opened by mistake
export function useDialect(next: Dialect) {
  if (dialect && dialect !== next)
    throw new Error(`The ${dialect} database is already open, ${next} can't open beside it`)

  dialect = next
  const tables = (next === 'pg'
    ? pg
    : sqlite) as unknown as Tables
  ;({
    trips,
    stops,
    legs,
    dayTrips,
    dayTripPins,
    journalEntries,
    photos,
    destinations,
    homes,
    users,
    guests,
    tripMembers,
    sessions,
    loginTokens,
    invites,
    apiKeys,
    accessRequests,
    subscriptions,
    suggestions,
    notifications,
    siteSettings,
  } = tables)
}

export function alias<T extends PgTable, A extends string>(table: T, name: A) {
  if (dialect === 'sqlite')
    return sqliteAlias(table as never, name) as unknown as ReturnType<typeof pgAlias<T, A>>

  return pgAlias(table, name)
}

export type Trip = typeof pg.trips.$inferSelect
export type NewTrip = typeof pg.trips.$inferInsert
export type Stop = typeof pg.stops.$inferSelect
export type NewStop = typeof pg.stops.$inferInsert
export type Leg = typeof pg.legs.$inferSelect
export type DayTrip = typeof pg.dayTrips.$inferSelect
export type DayTripPin = typeof pg.dayTripPins.$inferSelect
export type JournalEntry = typeof pg.journalEntries.$inferSelect
export type NewJournalEntry = typeof pg.journalEntries.$inferInsert
export type Photo = typeof pg.photos.$inferSelect
export type Destination = typeof pg.destinations.$inferSelect
export type Home = typeof pg.homes.$inferSelect
export type User = typeof pg.users.$inferSelect
export type Guest = typeof pg.guests.$inferSelect
export type TripMember = typeof pg.tripMembers.$inferSelect
export type Session = typeof pg.sessions.$inferSelect
export type Invite = typeof pg.invites.$inferSelect
export type ApiKey = typeof pg.apiKeys.$inferSelect
export type AccessRequest = typeof pg.accessRequests.$inferSelect
export type Subscription = typeof pg.subscriptions.$inferSelect
export type Suggestion = typeof pg.suggestions.$inferSelect
export type Notification = typeof pg.notifications.$inferSelect
