import { mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { drizzle } from 'drizzle-orm/node-sqlite'

export function createDb(path: string) {
  if (path !== ':memory:')
    mkdirSync(dirname(path), { recursive: true })

  const client = new DatabaseSync(path)
  client.exec('PRAGMA journal_mode = WAL')
  client.exec('PRAGMA busy_timeout = 5000')
  client.exec('PRAGMA foreign_keys = ON')

  return drizzle({ client })
}

export type Db = ReturnType<typeof createDb>
