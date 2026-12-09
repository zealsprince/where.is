import type { Db } from '../db/client.ts'
import type { User } from '../db/schema.ts'
import { eq, lte } from 'drizzle-orm'
import { DAY_MS } from '#lib/itinerary.ts'
import { sessions, users } from '../db/schema.ts'
import { generateToken, hashToken } from './tokens.ts'

export const SESSION_DAYS = 30

const SEEN_INTERVAL_MS = 60 * 60 * 1000

export async function createSession(db: Db, userId: number) {
  const token = generateToken()
  await db.insert(sessions).values({
    tokenHash: hashToken(token),
    userId,
    expiresAt: new Date(Date.now() + SESSION_DAYS * DAY_MS).toISOString(),
  })
  return token
}

export async function getSessionUser(db: Db, rawToken: string): Promise<User | null> {
  const [row] = await db.select({ session: sessions, user: users })
    .from(sessions)
    .innerJoin(users, eq(users.id, sessions.userId))
    .where(eq(sessions.tokenHash, hashToken(rawToken)))
  if (!row)
    return null

  const now = Date.now()
  if (Date.parse(row.session.expiresAt) <= now) {
    await db.delete(sessions).where(eq(sessions.id, row.session.id))
    return null
  }

  if (now - Date.parse(row.session.lastSeenAt) > SEEN_INTERVAL_MS) {
    await db.update(sessions)
      .set({
        lastSeenAt: new Date(now).toISOString(),
      })
      .where(eq(sessions.id, row.session.id))
  }

  return row.user
}

export async function deleteSession(db: Db, rawToken: string) {
  await db.delete(sessions).where(eq(sessions.tokenHash, hashToken(rawToken)))
}

export async function deleteExpiredSessions(db: Db) {
  await db.delete(sessions).where(lte(sessions.expiresAt, new Date().toISOString()))
}
