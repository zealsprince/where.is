import type { ServerInit } from '@sveltejs/kit/hooks'
import { db } from '#lib/server/db/index.ts'
import { runMigrations } from '#lib/server/db/migrate.ts'
import { seed } from '#lib/server/db/seed.ts'

export const init: ServerInit = () => {
  runMigrations(db)
  seed(db)
}
