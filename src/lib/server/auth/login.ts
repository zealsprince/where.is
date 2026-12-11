import type { Db } from '../db/client.ts'
import type { User } from '../db/schema.ts'
import { and, eq, gt, isNull } from 'drizzle-orm'
import { loginTokens, users } from '../db/schema.ts'
import { signUpsOpen } from '../policy.ts'
import { generateToken, hashToken } from './tokens.ts'

const LOGIN_TOKEN_MS = 15 * 60 * 1000

export function normalizeEmail(email: string) {
  return email.trim().toLowerCase()
}

export function isEmail(email: string) {
  return email.length <= 254 && /^[^\s@]+@[^\s@][^\s.@]*\.[^\s@]+$/.test(email)
}

// signUp is for an address with no account yet. Using the link makes the account, so long as sign-ups are still open
export async function issueLoginToken(db: Db, email: string, signUp = false) {
  const token = generateToken()
  await db.insert(loginTokens).values({
    tokenHash: hashToken(token),
    email: normalizeEmail(email),
    signUp,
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

// Whether the link would still sign someone in, without spending it. A sign-up link works for an address with no
// account only while sign-ups are open, and an ordinary one never makes an account
export async function loginTokenWorks(db: Db, rawToken: string) {
  const [token] = await db.select({ signUp: loginTokens.signUp, userId: users.id })
    .from(loginTokens)
    .leftJoin(users, eq(users.email, loginTokens.email))
    .where(unspent(rawToken, new Date().toISOString()))
  if (!token)
    return false

  return token.userId !== null || (token.signUp && await signUpsOpen(db))
}

export async function consumeLoginToken(db: Db, rawToken: string): Promise<User | null> {
  return db.transaction(async (tx) => {
    const now = new Date().toISOString()
    // Claiming the token in the update itself keeps it single use
    const [token] = await tx.update(loginTokens)
      .set({ usedAt: now })
      .where(unspent(rawToken, now))
      .returning({ email: loginTokens.email, signUp: loginTokens.signUp })
    if (!token)
      return null

    // The account is made here and nowhere earlier. A second link to the same address, or the same one pressed twice
    // at once, finds the row the first made
    if (token.signUp && await signUpsOpen(tx))
      await tx.insert(users).values({ email: token.email, signedUpAt: now }).onConflictDoNothing()

    return (await tx.update(users)
      .set({ lastLoginAt: now })
      .where(eq(users.email, token.email))
      .returning())[0] ?? null
  })
}
