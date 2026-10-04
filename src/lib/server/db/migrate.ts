import type { Db } from './client.ts'
import { migrate } from 'drizzle-orm/node-sqlite/migrator'

// Resolved against the process cwd, so the server has to start from the repo root (or /app in the image)
export function runMigrations(db: Db) {
  migrate(db, { migrationsFolder: 'drizzle' })
}
