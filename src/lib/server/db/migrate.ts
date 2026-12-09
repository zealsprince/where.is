import type { DatabaseSync } from 'node:sqlite'
import type { Db } from './client.ts'
import { readMigrationFiles } from 'drizzle-orm/migrator'
import { drizzle } from 'drizzle-orm/node-sqlite'
import { migrate as migrateSqlite } from 'drizzle-orm/node-sqlite/migrator'
import { migrate as migratePg } from 'drizzle-orm/pg-core/async'
import { openedAs } from './client.ts'

// Resolved against the process cwd, so the server has to start from the repo root (or /app in the image)
export async function runMigrations(db: Db) {
  const opened = openedAs(db)

  // SQLite keeps the synchronous migrator it always had, on the same connection, so the database I already have
  // sees exactly the same bookkeeping
  if (opened.dialect === 'sqlite') {
    migrateWithoutForeignKeys(opened.client)
    return
  }

  const config = { migrationsFolder: 'drizzle-pg' }
  await migratePg(readMigrationFiles(config), opened.db, config)
}

// A migration that rebuilds a table drops the old one, and with foreign keys on that deletes its rows first and runs
// every ON DELETE CASCADE pointing at it: rebuilding trips would empty stops, legs, entries and photos without an
// error. The pragma does nothing inside a transaction and the migrator runs everything in one, so it goes off here on
// the connection before the migrator starts. Nothing is enforced meanwhile, so a migration that left a reference
// dangling is caught before the site starts on it
function migrateWithoutForeignKeys(client: DatabaseSync) {
  if (client.isTransaction)
    throw new Error('Migrations have to start outside a transaction, or foreign keys stay on through them')

  client.exec('PRAGMA foreign_keys = OFF')
  try {
    migrateSqlite(drizzle({ client }), { migrationsFolder: 'drizzle' })

    const broken = client.prepare('PRAGMA foreign_key_check').all()
    if (broken.length)
      throw new Error(`The migrations left ${broken.length} broken references behind: ${JSON.stringify(broken.slice(0, 5))}`)
  }
  finally {
    client.exec('PRAGMA foreign_keys = ON')
  }
}
