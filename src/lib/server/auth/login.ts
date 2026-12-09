import type { Db } from '../db/client.ts'
import type { User } from '../db/schema.ts'
import { and, eq, gt, isNull } from 'drizzle-orm'
import { loginTokens, users } from '../db/schema.ts'
import { generateToken, hashToken } from './tokens.ts'

const LOGIN_TOKEN_MS = 15 * 60 * 1000

export function normalizeEmail(email: string) {
  return email.trim().toLowerCase()
}

export function isEmail(email: string) {
  return email.length <= 254 && /^[^\s@]+@[^\s@][^\s.@]*\.[^\s@]+$/.test(email)
}

export async function issueLoginToken(db: Db, email: string) {
  const token = generateToken()
  await db.insert(loginTokens).values({
    tokenHash: hashToken(token),
    email: normalizeEmail(email),
    expiresAt: new Date(Date.now() + LOGIN_TOKEN_MS).toISOString(),
  })
  return token
}

function unspent(rawToken: string, now: string) {
  return and(
    eq(loginTokens.tokenHash, hashToken(rawToken)),
    isNull(loginTokens.usedAt),
    gt(loginTokens.expiresAt, now),
  )
}

// Whether the link would still sign someone in, without spending it
export async function loginTokenWorks(db: Db, rawToken: string) {
  return Boolean((await db.select({ id: users.id })
    .from(loginTokens)
    .innerJoin(users, eq(users.email, loginTokens.email))
    .where(unspent(rawToken, new Date().toISOString())))[0])
}

export async function consumeLoginToken(db: Db, rawToken: string): Promise<User | null> {
  return db.transaction(async (tx) => {
    const now = new Date().toISOString()
    // Claiming the token in the update itself keeps it single use
    const [token] = await tx.update(loginTokens)
      .set({ usedAt: now })
      .where(unspent(rawToken, now))
      .returning({ email: loginTokens.email })
    if (!token)
      return null

    return (await tx.update(users)
      .set({ lastLoginAt: now })
      .where(eq(users.email, token.email))
      .returning())[0] ?? null
  })
}
