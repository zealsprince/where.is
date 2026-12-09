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
    migrateSqlite(drizzle({ client: opened.client }), { migrationsFolder: 'drizzle' })
    return
  }

  const config = { migrationsFolder: 'drizzle-pg' }
  await migratePg(readMigrationFiles(config), opened.db, config)
}
