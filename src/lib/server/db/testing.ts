import type { Db } from './client.ts'
import process from 'node:process'
import { PGlite } from '@electric-sql/pglite'
import { getTableName, is, sql } from 'drizzle-orm'
import { PgTable } from 'drizzle-orm/pg-core'
import { drizzle } from 'drizzle-orm/pglite'
import { createDb, register } from './client.ts'
import { runMigrations } from './migrate.ts'
import * as pg from './schema.pg.ts'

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
