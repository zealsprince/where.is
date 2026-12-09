import type { Db } from './client.ts'
import process from 'node:process'
import { PGlite } from '@electric-sql/pglite'
import { getTableName, is, sql } from 'drizzle-orm'
import { PgTable } from 'drizzle-orm/pg-core'
import { drizzle } from 'drizzle-orm/pglite'
import { createDb, register } from './client.ts'
import { runMigrations } from './migrate.ts'
import * as pg from './schema.pg.ts'
import { guests, users } from './schema.ts'

// TEST_DB=postgres runs the suite on an in-process Postgres, anything else on SQLite in memory
export const TEST_DB = process.env.TEST_DB === 'postgres'
  ? 'postgres'
  : 'sqlite'

let postgres: Db | undefined

// A fresh, migrated, empty database. Postgres takes a second to start, so each test file keeps one and empties it
// between tests rather than starting another. Identities restart, so ids come out as they would on a new database
export async function testDb() {
  if (TEST_DB === 'sqlite') {
    const db = createDb(':memory:')
    await runMigrations(db)
    return db
  }

  if (!postgres) {
    const db = drizzle({
      client: new PGlite(),
    }) as unknown as Db
    register(db, { dialect: 'pg', db })
    await runMigrations(db)
    postgres = db
    return db
  }

  const tables = Object.values(pg).filter(table => is(table, PgTable)).map(table => sql.identifier(getTableName(table)))
  await postgres.execute(sql`truncate ${sql.join(tables, sql`, `)} restart identity cascade`)
  return postgres
}

// Stands in for db/index.ts in tests that reach the app's own database:
// vi.mock('#lib/server/db/index.ts', async () => (await import('#lib/server/db/testing.ts')).testDbModule())
export async function testDbModule() {
  return { db: await testDb() }
}

// Someone who can own things, the way ensureOwner leaves the site's owner. A test after a second, separate owner
// calls it again with another address: the code never makes one, but the policy has to hold for it
export async function testOwner(db: Db, email = 'owner@example.com') {
  return (await db.insert(users).values({ email, role: 'owner' }).returning())[0]
}

// Someone let in as a guest of that owner
export async function testGuest(db: Db, ownerId: number, email: string) {
  const [user] = await db.insert(users).values({ email }).returning()
  await db.insert(guests).values({ ownerId, guestId: user.id })
  return user
}
