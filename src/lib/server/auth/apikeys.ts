import type { Db } from '../db/client.ts'
import type { User } from '../db/schema.ts'
import type { Actor } from '../policy.ts'
import { and, desc, eq, isNull } from 'drizzle-orm'
import { apiKeys, users } from '../db/schema.ts'
import { apiKeysEditableBy, canUseApi } from '../policy.ts'
import { generateToken, hashToken } from './tokens.ts'

const API_KEY_PREFIX = 'wis_'

// Everything but the hash, which never leaves the server
function listed() {
  return {
    id: apiKeys.id,
    name: apiKeys.name,
    createdAt: apiKeys.createdAt,
    lastUsedAt: apiKeys.lastUsedAt,
    revokedAt: apiKeys.revokedAt,
  }
}

export async function createApiKey(db: Db, userId: number, name: string) {
  const key = `${API_KEY_PREFIX}${generateToken()}`
  const [row] = await db.insert(apiKeys)
    .values({
      userId,
      name,
      tokenHash: hashToken(key),
    })
    .returning(listed())
  return { key, row }
}

export async function resolveApiKey(db: Db, rawKey: string): Promise<User | null> {
  const [row] = await db.select({ keyId: apiKeys.id, user: users })
    .from(apiKeys)
    .innerJoin(users, eq(users.id, apiKeys.userId))
    .where(and(eq(apiKeys.tokenHash, hashToken(rawKey)), isNull(apiKeys.revokedAt)))

  // A key is only ever as good as its user's standing, so it stops working the moment they may no longer use the API
  if (!row || !canUseApi(row.user))
    return null

  await db.update(apiKeys)
    .set({
      lastUsedAt: new Date().toISOString(),
    })
    .where(eq(apiKeys.id, row.keyId))

  return row.user
}

export async function revokeApiKey(db: Db, actor: Actor, id: number) {
  await db.update(apiKeys)
    .set({
      revokedAt: new Date().toISOString(),
    })
    .where(and(eq(apiKeys.id, id), apiKeysEditableBy(actor), isNull(apiKeys.revokedAt)))
}

export async function listApiKeys(db: Db, userId: number) {
  return db.select(listed())
    .from(apiKeys)
    .where(eq(apiKeys.userId, userId))
    .orderBy(desc(apiKeys.createdAt), desc(apiKeys.id))
}
