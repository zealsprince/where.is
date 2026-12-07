import type { Db } from '../db/client.ts'
import type { User } from '../db/schema.ts'
import { eq, lte } from 'drizzle-orm'
import { DAY_MS } from '#lib/itinerary.ts'
import { sessions, users } from '../db/schema.ts'
import { generateToken, hashToken } from './tokens.ts'

export const SESSION_DAYS = 30

const SEEN_INTERVAL_MS = 60 * 60 * 1000

export function createSession(db: Db, userId: number) {
  const token = generateToken()
  db.insert(sessions).values({
    tokenHash: hashToken(token),
    userId,
    expiresAt: new Date(Date.now() + SESSION_DAYS * DAY_MS).toISOString(),
  }).run()
  return token
}

export function getSessionUser(db: Db, rawToken: string): User | null {
  const row = db.select({ session: sessions, user: users })
    .from(sessions)
    .innerJoin(users, eq(users.id, sessions.userId))
    .where(eq(sessions.tokenHash, hashToken(rawToken)))
    .get()
  if (!row)
    return null

  const now = Date.now()
  if (Date.parse(row.session.expiresAt) <= now) {
    db.delete(sessions).where(eq(sessions.id, row.session.id)).run()
    return null
  }

  if (now - Date.parse(row.session.lastSeenAt) > SEEN_INTERVAL_MS) {
    db.update(sessions)
      .set({
        lastSeenAt: new Date(now).toISOString(),
      })
      .where(eq(sessions.id, row.session.id))
      .run()
  }

  return row.user
}

export function deleteSession(db: Db, rawToken: string) {
  db.delete(sessions).where(eq(sessions.tokenHash, hashToken(rawToken))).run()
}

export function deleteExpiredSessions(db: Db) {
  db.delete(sessions).where(lte(sessions.expiresAt, new Date().toISOString())).run()
}
