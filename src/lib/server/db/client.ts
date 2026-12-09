import type { PgAsyncDatabase } from 'drizzle-orm/pg-core/async'
import type { PgQueryResultHKT } from 'drizzle-orm/pg-core/session'
import type { SqliteProxyExecutors } from 'drizzle-orm/sqlite-proxy'
import type { Dialect } from './schema.ts'
import { AsyncLocalStorage } from 'node:async_hooks'
import { mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { drizzle as drizzlePg } from 'drizzle-orm/node-postgres'
import { nodeSQLiteCodecs } from 'drizzle-orm/node-sqlite/codecs'
import { drizzle as drizzleSqlite } from 'drizzle-orm/sqlite-proxy'
import pg from 'pg'
import { useDialect } from './schema.ts'

// Typed as Postgres whichever backend is open, see schema.ts
export type Db = PgAsyncDatabase<PgQueryResultHKT, any>

// What the migrations need to reach under the query builder
export type Opened
  = | { dialect: 'sqlite', client: DatabaseSync }
    | { dialect: 'pg', db: Db }

const opened = new WeakMap<Db, Opened>()

export function openedAs(db: Db) {
  const handle = opened.get(db)
  if (!handle)
    throw new Error('That database was not opened through createDb')

  return handle
}

export function register(db: Db, handle: Opened) {
  useDialect(handle.dialect satisfies Dialect)
  opened.set(db, handle)
  return db
}

const POSTGRES_URL = /^postgres(?:ql)?:\/\//

// A postgres:// URL opens Postgres, anything else is the path of a SQLite file
export function createDb(location: string) {
  if (POSTGRES_URL.test(location)) {
    const pool = new pg.Pool({ connectionString: location })

    // An idle connection the server drops raises this, and unheard it would take the process down. The pool replaces it
    pool.on('error', error => console.error('[db] lost an idle Postgres connection:', error))

    const db = drizzlePg({ client: pool }) as unknown as Db
    return register(db, { dialect: 'pg', db })
  }

  if (location !== ':memory:')
    mkdirSync(dirname(location), { recursive: true })

  const client = new DatabaseSync(location)
  client.exec('PRAGMA journal_mode = WAL')
  client.exec('PRAGMA busy_timeout = 5000')
  client.exec('PRAGMA foreign_keys = ON')

  return register(sqliteDb(client), { dialect: 'sqlite', client })
}

// node:sqlite has one connection and runs each statement synchronously, but a transaction now spans awaits. Anything
// that ran on the connection in one of those gaps would land inside the open transaction, and commit or roll back
// with it. So a transaction holds the connection: statements from anywhere else wait for it to end, and
// transactions queue up one behind the other. AsyncLocalStorage tells the transaction's own statements apart
function sqliteDb(client: DatabaseSync) {
  const context = new AsyncLocalStorage<object>()
  let open: { owner: object, done: Promise<void> } | undefined
  let queue: Promise<unknown> = Promise.resolve()

  const holder = () => open && context.getStore() !== open.owner
    ? open
    : undefined

  async function gate<T>(run: () => T) {
    for (let held = holder(); held; held = holder())
      await held.done

    return run()
  }

  // node:sqlite hands rows back with a null prototype, so object rows get copied the way drizzle's own driver does
  function prepare(query: string, rowMode?: 'array' | 'object') {
    const statement = client.prepare(query)
    statement.setReturnArrays(rowMode !== 'object')
    return statement
  }

  const copy = (row: object) => ({ ...row })

  const executors = {
    all: (query: string, params: unknown[], rowMode?: 'array' | 'object') => gate(() => {
      const rows = prepare(query, rowMode).all(...params as never[])
      return rowMode === 'object'
        ? rows.map(copy)
        : rows
    }),
    get: (query: string, params: unknown[], rowMode?: 'array' | 'object') => gate(() => {
      const row = prepare(query, rowMode).get(...params as never[])
      return row && rowMode === 'object'
        ? copy(row)
        : row
    }),
    run: (query: string, params: unknown[]) => gate(() => client.prepare(query).run(...params as never[])),
  } as SqliteProxyExecutors

  // The codecs node:sqlite's own driver decodes with, for booleans and JSON among others
  const db = drizzleSqlite(executors, { codecs: nodeSQLiteCodecs })
  const transaction = db.transaction.bind(db)

  db.transaction = (work, config) => {
    // It would wait on itself forever. Inside a transaction, nest through tx.transaction instead
    if (open && context.getStore() === open.owner)
      throw new Error('db.transaction was called inside a transaction')

    const turn = queue.then(async () => {
      const owner = {}
      let release!: () => void
      open = {
        owner,
        done: new Promise(resolve => release = resolve),
      }

      try {
        return await context.run(owner, () => transaction(work, config))
      }
      finally {
        open = undefined
        release()
      }
    })

    queue = turn.catch(() => {})
    return turn
  }

  return db as unknown as Db
}
