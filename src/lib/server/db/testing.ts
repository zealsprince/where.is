import type { Db } from './client.ts'
import process from 'node:process'
import { PGlite } from '@electric-sql/pglite'
import { getTableName, is, sql } from 'drizzle-orm'
import { PgTable } from 'drizzle-orm/pg-core'
import { drizzle } from 'drizzle-orm/pglite'
import { setSpacesMode } from '../policy.ts'
import { createDb, openedAs, register } from './client.ts'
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

  await emptyDb(postgres)
  return postgres
}

const tableNames = () => Object.values(pg).filter(table => is(table, PgTable)).map(table => getTableName(table))

// Every row out of every table, for a test file that keeps one database and wants it empty again part way through
export async function emptyDb(db: Db) {
  const opened = openedAs(db)
  if (opened.dialect === 'pg') {
    const tables = tableNames().map(name => sql.identifier(name))
    await db.execute(sql`truncate ${sql.join(tables, sql`, `)} restart identity cascade`)
    return
  }

  opened.client.exec('PRAGMA foreign_keys = OFF')
  for (const name of tableNames())
    opened.client.exec(`DELETE FROM "${name}"`)
  opened.client.exec('DELETE FROM sqlite_sequence')
  opened.client.exec('PRAGMA foreign_keys = ON')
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

// Someone with a space of their own at /@handle, the way giving or opening one leaves them. Only counts as one while
// spaces are on
export async function testTraveller(db: Db, email: string, handle: string) {
  return (await db.insert(users).values({ email, handle, space: 'active' }).returning())[0]
}

// ── Isolation ──

// Who the isolation suites set against each other, A reaching for what's B's. The site's owner, a second owner made
// by hand that nothing in the app makes but the policy has to hold against, or a traveller
export type Side = 'owner' | 'second owner' | 'traveller'

export const MATCHUPS: { a: Side, b: Side }[] = [
  { a: 'owner', b: 'second owner' },
  { a: 'owner', b: 'traveller' },
  { a: 'traveller', b: 'owner' },
  { a: 'traveller', b: 'traveller' },
]

// A and B as one matchup has them, with spaces on whenever a traveller is in it
export async function testSides(db: Db, { a, b }: { a: Side, b: Side }, emails = { a: 'a@example.com', b: 'b@example.com' }) {
  setSpacesMode(a === 'traveller' || b === 'traveller'
    ? 'invite'
    : 'off')

  const make = (side: Side, email: string, handle: string) => side === 'traveller'
    ? testTraveller(db, email, handle)
    : testOwner(db, email)

  return {
    a: await make(a, emails.a, 'a'),
    b: await make(b, emails.b, 'b'),
  }
}

// What a page's [[space]] part is for someone's things: nothing for an owner's, @handle for a traveller's
export function spaceParams(user: { handle: string | null, space: string | null }): { space?: string } {
  return user.handle && user.space === 'active'
    ? { space: `@${user.handle}` }
    : {}
}
