import type { Column } from 'drizzle-orm'
import { getTableName, is, SQL } from 'drizzle-orm'
import { getTableConfig as pgTable, PgTable } from 'drizzle-orm/pg-core'
import { getTableConfig as sqliteTable, SQLiteTable } from 'drizzle-orm/sqlite-core'
import { describe, expect, expectTypeOf, it } from 'vitest'
import { openedAs } from './client.ts'
import * as pg from './schema.pg.ts'
import * as sqlite from './schema.sqlite.ts'
import { TEST_DB, testDb } from './testing.ts'

type Config = ReturnType<typeof sqliteTable> | ReturnType<typeof pgTable>

// The two dialects name their integers apart, which is all that differs between a SQLite and a Postgres integer here
const kind = (column: Column) => column.dataType.replace(/^number int\d+$/, 'number int')

function shape({ name, columns, foreignKeys, indexes }: Config) {
  return {
    name,
    columns: columns.map(column => ({
      name: column.name,
      kind: kind(column),
      notNull: column.notNull,
      primary: column.primary,
      unique: column.isUnique,
      enumValues: column.enumValues,
      default: is(column.default, SQL)
        ? 'sql'
        : column.default,
    })),
    foreignKeys: foreignKeys.map((key) => {
      const reference = key.reference()
      return {
        columns: reference.columns.map(column => column.name),
        table: getTableName(reference.foreignTable),
        foreignColumns: reference.foreignColumns.map(column => column.name),
        // Postgres spells out the default that SQLite leaves unset
        onDelete: key.onDelete ?? 'no action',
      }
    }),
    indexes: indexes.map(({ config }) => ({
      name: config.name,
      unique: config.unique,
      columns: config.columns.map(column => (column as Column).name),
    })),
  }
}

const sqliteTables = Object.fromEntries(Object.entries(sqlite).filter(([, value]) => is(value, SQLiteTable)))
const pgTables = Object.fromEntries(Object.entries(pg).filter(([, value]) => is(value, PgTable)))

// Row types, which svelte-check holds to and the test run doesn't
expectTypeOf<typeof pg.trips.$inferSelect>().toEqualTypeOf<typeof sqlite.trips.$inferSelect>()
expectTypeOf<typeof pg.trips.$inferInsert>().toEqualTypeOf<typeof sqlite.trips.$inferInsert>()
expectTypeOf<typeof pg.stops.$inferSelect>().toEqualTypeOf<typeof sqlite.stops.$inferSelect>()
expectTypeOf<typeof pg.stops.$inferInsert>().toEqualTypeOf<typeof sqlite.stops.$inferInsert>()
expectTypeOf<typeof pg.legs.$inferSelect>().toEqualTypeOf<typeof sqlite.legs.$inferSelect>()
expectTypeOf<typeof pg.legs.$inferInsert>().toEqualTypeOf<typeof sqlite.legs.$inferInsert>()
expectTypeOf<typeof pg.dayTrips.$inferSelect>().toEqualTypeOf<typeof sqlite.dayTrips.$inferSelect>()
expectTypeOf<typeof pg.dayTrips.$inferInsert>().toEqualTypeOf<typeof sqlite.dayTrips.$inferInsert>()
expectTypeOf<typeof pg.dayTripPins.$inferSelect>().toEqualTypeOf<typeof sqlite.dayTripPins.$inferSelect>()
expectTypeOf<typeof pg.dayTripPins.$inferInsert>().toEqualTypeOf<typeof sqlite.dayTripPins.$inferInsert>()
expectTypeOf<typeof pg.journalEntries.$inferSelect>().toEqualTypeOf<typeof sqlite.journalEntries.$inferSelect>()
expectTypeOf<typeof pg.journalEntries.$inferInsert>().toEqualTypeOf<typeof sqlite.journalEntries.$inferInsert>()
expectTypeOf<typeof pg.photos.$inferSelect>().toEqualTypeOf<typeof sqlite.photos.$inferSelect>()
expectTypeOf<typeof pg.photos.$inferInsert>().toEqualTypeOf<typeof sqlite.photos.$inferInsert>()
expectTypeOf<typeof pg.destinations.$inferSelect>().toEqualTypeOf<typeof sqlite.destinations.$inferSelect>()
expectTypeOf<typeof pg.destinations.$inferInsert>().toEqualTypeOf<typeof sqlite.destinations.$inferInsert>()
expectTypeOf<typeof pg.homes.$inferSelect>().toEqualTypeOf<typeof sqlite.homes.$inferSelect>()
expectTypeOf<typeof pg.homes.$inferInsert>().toEqualTypeOf<typeof sqlite.homes.$inferInsert>()
expectTypeOf<typeof pg.users.$inferSelect>().toEqualTypeOf<typeof sqlite.users.$inferSelect>()
expectTypeOf<typeof pg.users.$inferInsert>().toEqualTypeOf<typeof sqlite.users.$inferInsert>()
expectTypeOf<typeof pg.guests.$inferSelect>().toEqualTypeOf<typeof sqlite.guests.$inferSelect>()
expectTypeOf<typeof pg.guests.$inferInsert>().toEqualTypeOf<typeof sqlite.guests.$inferInsert>()
expectTypeOf<typeof pg.tripMembers.$inferSelect>().toEqualTypeOf<typeof sqlite.tripMembers.$inferSelect>()
expectTypeOf<typeof pg.tripMembers.$inferInsert>().toEqualTypeOf<typeof sqlite.tripMembers.$inferInsert>()
expectTypeOf<typeof pg.sessions.$inferSelect>().toEqualTypeOf<typeof sqlite.sessions.$inferSelect>()
expectTypeOf<typeof pg.sessions.$inferInsert>().toEqualTypeOf<typeof sqlite.sessions.$inferInsert>()
expectTypeOf<typeof pg.loginTokens.$inferSelect>().toEqualTypeOf<typeof sqlite.loginTokens.$inferSelect>()
expectTypeOf<typeof pg.loginTokens.$inferInsert>().toEqualTypeOf<typeof sqlite.loginTokens.$inferInsert>()
expectTypeOf<typeof pg.invites.$inferSelect>().toEqualTypeOf<typeof sqlite.invites.$inferSelect>()
expectTypeOf<typeof pg.invites.$inferInsert>().toEqualTypeOf<typeof sqlite.invites.$inferInsert>()
expectTypeOf<typeof pg.apiKeys.$inferSelect>().toEqualTypeOf<typeof sqlite.apiKeys.$inferSelect>()
expectTypeOf<typeof pg.apiKeys.$inferInsert>().toEqualTypeOf<typeof sqlite.apiKeys.$inferInsert>()
expectTypeOf<typeof pg.accessRequests.$inferSelect>().toEqualTypeOf<typeof sqlite.accessRequests.$inferSelect>()
expectTypeOf<typeof pg.accessRequests.$inferInsert>().toEqualTypeOf<typeof sqlite.accessRequests.$inferInsert>()
expectTypeOf<typeof pg.subscriptions.$inferSelect>().toEqualTypeOf<typeof sqlite.subscriptions.$inferSelect>()
expectTypeOf<typeof pg.subscriptions.$inferInsert>().toEqualTypeOf<typeof sqlite.subscriptions.$inferInsert>()
expectTypeOf<typeof pg.suggestions.$inferSelect>().toEqualTypeOf<typeof sqlite.suggestions.$inferSelect>()
expectTypeOf<typeof pg.suggestions.$inferInsert>().toEqualTypeOf<typeof sqlite.suggestions.$inferInsert>()
expectTypeOf<typeof pg.notifications.$inferSelect>().toEqualTypeOf<typeof sqlite.notifications.$inferSelect>()
expectTypeOf<typeof pg.notifications.$inferInsert>().toEqualTypeOf<typeof sqlite.notifications.$inferInsert>()
expectTypeOf<typeof pg.siteSettings.$inferSelect>().toEqualTypeOf<typeof sqlite.siteSettings.$inferSelect>()
expectTypeOf<typeof pg.siteSettings.$inferInsert>().toEqualTypeOf<typeof sqlite.siteSettings.$inferInsert>()

describe('the two schemas', () => {
  it('have the same tables', () => {
    expect(Object.keys(pgTables).sort()).toEqual(Object.keys(sqliteTables).sort())
  })

  it.each(Object.keys(sqliteTables))('agree on %s', (key) => {
    expect(shape(pgTable(pgTables[key] as PgTable))).toEqual(shape(sqliteTable(sqliteTables[key] as SQLiteTable)))
  })
})

describe('the test database', () => {
  it('runs on the backend TEST_DB asked for', async () => {
    expect(openedAs(await testDb()).dialect).toBe(TEST_DB === 'postgres'
      ? 'pg'
      : 'sqlite')
  })
})
