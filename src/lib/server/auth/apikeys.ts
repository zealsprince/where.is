import type { Db } from '../db/client.ts'
import type { User } from '../db/schema.ts'
import { and, desc, eq, isNull } from 'drizzle-orm'
import { apiKeys, users } from '../db/schema.ts'
import { generateToken, hashToken } from './tokens.ts'

const API_KEY_PREFIX = 'wis_'

// Everything but the hash, which never leaves the server
const listed = {
  id: apiKeys.id,
  name: apiKeys.name,
  createdAt: apiKeys.createdAt,
  lastUsedAt: apiKeys.lastUsedAt,
  revokedAt: apiKeys.revokedAt,
}

export function createApiKey(db: Db, userId: number, name: string) {
  const key = `${API_KEY_PREFIX}${generateToken()}`
  const row = db.insert(apiKeys)
    .values({
      userId,
      name,
      tokenHash: hashToken(key),
    })
    .returning(listed)
    .get()
  return { key, row }
}

export function resolveApiKey(db: Db, rawKey: string): User | null {
  const row = db.select({ keyId: apiKeys.id, user: users })
    .from(apiKeys)
    .innerJoin(users, eq(users.id, apiKeys.userId))
    .where(and(eq(apiKeys.tokenHash, hashToken(rawKey)), isNull(apiKeys.revokedAt)))
    .get()

  // The API is mine alone, so a key stops working if its user isn't the owner anymore
  if (!row || row.user.role !== 'owner')
    return null

  db.update(apiKeys)
    .set({
      lastUsedAt: new Date().toISOString(),
    })
    .where(eq(apiKeys.id, row.keyId))
    .run()

  return row.user
}

export function revokeApiKey(db: Db, id: number, userId: number) {
  db.update(apiKeys)
    .set({
      revokedAt: new Date().toISOString(),
    })
    .where(and(eq(apiKeys.id, id), eq(apiKeys.userId, userId), isNull(apiKeys.revokedAt)))
    .run()
}

export function listApiKeys(db: Db, userId: number) {
  return db.select(listed)
    .from(apiKeys)
    .where(eq(apiKeys.userId, userId))
    .orderBy(desc(apiKeys.createdAt), desc(apiKeys.id))
    .all()
}
