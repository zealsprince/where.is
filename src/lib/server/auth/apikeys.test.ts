import type { Db } from '../db/client.ts'
import { eq } from 'drizzle-orm'
import { beforeEach, describe, expect, it } from 'vitest'
import { apiKeys, users } from '../db/schema.ts'
import { testDb } from '../db/testing.ts'
import { createApiKey, listApiKeys, resolveApiKey, revokeApiKey } from './apikeys.ts'
import { ensureOwner } from './owner.ts'
import { hashToken } from './tokens.ts'

let db: Db
let owner: typeof users.$inferSelect

beforeEach(async () => {
  db = await testDb()
  owner = await ensureOwner(db, 'owner@example.com')
})

describe('api keys', () => {
  it('resolves a fresh key to the owner and marks it used', async () => {
    const { key, row } = await createApiKey(db, owner.id, 'laptop')
    expect(key).toMatch(/^wis_[\w-]{43}$/)
    expect(row.lastUsedAt).toBeNull()

    expect((await resolveApiKey(db, key))?.id).toBe(owner.id)
    expect((await db.select().from(apiKeys))[0]?.lastUsedAt).not.toBeNull()
  })

  it('returns null for an unknown key', async () => {
    await createApiKey(db, owner.id, 'laptop')
    expect(await resolveApiKey(db, 'wis_nope')).toBeNull()
  })

  it('returns null once revoked', async () => {
    const { key, row } = await createApiKey(db, owner.id, 'laptop')
    await revokeApiKey(db, row.id, owner.id)
    expect(await resolveApiKey(db, key)).toBeNull()
  })

  it('doesn\'t revoke another user\'s key', async () => {
    const [guest] = await db.insert(users).values({ email: 'sam@example.com' }).returning()
    const { key, row } = await createApiKey(db, owner.id, 'laptop')
    await revokeApiKey(db, row.id, guest.id)
    expect((await resolveApiKey(db, key))?.id).toBe(owner.id)
  })

  it('returns null for a guest\'s key', async () => {
    const [guest] = await db.insert(users).values({ email: 'sam@example.com' }).returning()
    const { key } = await createApiKey(db, guest.id, 'sneaky')
    expect(await resolveApiKey(db, key)).toBeNull()
  })

  it('stores only the hash of the key', async () => {
    const { key, row } = await createApiKey(db, owner.id, 'laptop')
    const [stored] = await db.select().from(apiKeys).where(eq(apiKeys.id, row.id))
    expect(stored?.tokenHash).not.toBe(key)
    expect(stored?.tokenHash).toBe(hashToken(key))
  })

  it('lists the user\'s keys newest first without the hash', async () => {
    const [guest] = await db.insert(users).values({ email: 'sam@example.com' }).returning()
    await createApiKey(db, owner.id, 'first')
    await createApiKey(db, guest.id, 'not mine')
    await createApiKey(db, owner.id, 'second')

    const keys = await listApiKeys(db, owner.id)
    expect(keys.map(key => key.name)).toEqual(['second', 'first'])
    expect(keys.every(key => !('tokenHash' in key))).toBe(true)
  })
})
