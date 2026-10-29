import { eq } from 'drizzle-orm'
import { beforeEach, describe, expect, it } from 'vitest'
import { createDb } from '../db/client.ts'
import { runMigrations } from '../db/migrate.ts'
import { apiKeys, users } from '../db/schema.ts'
import { createApiKey, listApiKeys, resolveApiKey, revokeApiKey } from './apikeys.ts'
import { ensureOwner } from './owner.ts'
import { hashToken } from './tokens.ts'

let db: ReturnType<typeof createDb>
let owner: typeof users.$inferSelect

beforeEach(() => {
  db = createDb(':memory:')
  runMigrations(db)
  owner = ensureOwner(db, 'owner@example.com')
})

describe('api keys', () => {
  it('resolves a fresh key to the owner and marks it used', () => {
    const { key, row } = createApiKey(db, owner.id, 'laptop')
    expect(key).toMatch(/^wis_[\w-]{43}$/)
    expect(row.lastUsedAt).toBeNull()

    expect(resolveApiKey(db, key)?.id).toBe(owner.id)
    expect(db.select().from(apiKeys).get()?.lastUsedAt).not.toBeNull()
  })

  it('returns null for an unknown key', () => {
    createApiKey(db, owner.id, 'laptop')
    expect(resolveApiKey(db, 'wis_nope')).toBeNull()
  })

  it('returns null once revoked', () => {
    const { key, row } = createApiKey(db, owner.id, 'laptop')
    revokeApiKey(db, row.id, owner.id)
    expect(resolveApiKey(db, key)).toBeNull()
  })

  it('doesn\'t revoke another user\'s key', () => {
    const guest = db.insert(users).values({ email: 'sam@example.com' }).returning().get()
    const { key, row } = createApiKey(db, owner.id, 'laptop')
    revokeApiKey(db, row.id, guest.id)
    expect(resolveApiKey(db, key)?.id).toBe(owner.id)
  })

  it('returns null for a guest\'s key', () => {
    const guest = db.insert(users).values({ email: 'sam@example.com' }).returning().get()
    const { key } = createApiKey(db, guest.id, 'sneaky')
    expect(resolveApiKey(db, key)).toBeNull()
  })

  it('stores only the hash of the key', () => {
    const { key, row } = createApiKey(db, owner.id, 'laptop')
    const stored = db.select().from(apiKeys).where(eq(apiKeys.id, row.id)).get()
    expect(stored?.tokenHash).not.toBe(key)
    expect(stored?.tokenHash).toBe(hashToken(key))
  })

  it('lists the user\'s keys newest first without the hash', () => {
    const guest = db.insert(users).values({ email: 'sam@example.com' }).returning().get()
    createApiKey(db, owner.id, 'first')
    createApiKey(db, guest.id, 'not mine')
    createApiKey(db, owner.id, 'second')

    const keys = listApiKeys(db, owner.id)
    expect(keys.map(key => key.name)).toEqual(['second', 'first'])
    expect(keys.every(key => !('tokenHash' in key))).toBe(true)
  })
})
