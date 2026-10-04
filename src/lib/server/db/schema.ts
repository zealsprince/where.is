import { sql } from 'drizzle-orm'
import { index, integer, real, sqliteTable, text } from 'drizzle-orm/sqlite-core'

const now = sql`(strftime('%Y-%m-%dT%H:%M:%fZ','now'))`

export const trips = sqliteTable('trips', {
  id: integer().primaryKey({ autoIncrement: true }),
  slug: text().notNull().unique(),
  title: text().notNull(),
  summary: text(),
  startDate: text().notNull(),
  endDate: text(),
  visibility: text({
    enum: ['public', 'guests', 'private'],
  }).notNull().default('guests'),
  createdAt: text().notNull().default(now),
  updatedAt: text().notNull().default(now),
})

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
  note: text(),
}, table => [
  index('stops_trip_position_idx').on(table.tripId, table.position),
])

export type Trip = typeof trips.$inferSelect
export type NewTrip = typeof trips.$inferInsert
export type Stop = typeof stops.$inferSelect
export type NewStop = typeof stops.$inferInsert
