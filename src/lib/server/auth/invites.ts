import type { Db } from '../db/client.ts'
import type { Invite, User } from '../db/schema.ts'
import { and, eq, gt, isNull, or } from 'drizzle-orm'
import { invites, users } from '../db/schema.ts'
import { normalizeEmail } from './login.ts'
import { generateToken, hashToken } from './tokens.ts'

export function createInvite(db: Db, ownerId: number, note: string | null, expiresAt?: string | null, email?: string | null) {
  const token = generateToken()
  db.insert(invites).values({
    tokenHash: hashToken(token),
    note,
    email: email
      ? normalizeEmail(email)
      : null,
    createdBy: ownerId,
    expiresAt: expiresAt ?? null,
  }).run()
  return token
}

function usable(rawToken: string) {
  return and(
    eq(invites.tokenHash, hashToken(rawToken)),
    isNull(invites.usedAt),
    or(isNull(invites.expiresAt), gt(invites.expiresAt, new Date().toISOString())),
  )
}

export function getInvite(db: Db, rawToken: string): Invite | null {
  return db.select().from(invites).where(usable(rawToken)).get() ?? null
}

export function redeemInvite(db: Db, rawToken: string, email: string): User | null {
  const address = normalizeEmail(email)
  return db.transaction((tx) => {
    const invite = tx.select({ id: invites.id }).from(invites).where(usable(rawToken)).get()
    if (!invite)
      return null

    const user = tx.select().from(users).where(eq(users.email, address)).get()
      ?? tx.insert(users).values({ email: address }).returning().get()

    tx.update(invites)
      .set({
        usedAt: new Date().toISOString(),
        usedBy: user.id,
      })
      .where(eq(invites.id, invite.id))
      .run()

    return user
  })
}
