import type { Db } from '../db/client.ts'
import type { Invite, User } from '../db/schema.ts'
import { and, eq, gt, isNull, or } from 'drizzle-orm'
import { guests, invites, users } from '../db/schema.ts'
import { normalizeEmail } from './login.ts'
import { generateToken, hashToken } from './tokens.ts'

export async function createInvite(db: Db, ownerId: number, note: string | null, expiresAt?: string | null, email?: string | null) {
  const token = generateToken()
  await db.insert(invites).values({
    tokenHash: hashToken(token),
    note,
    email: email
      ? normalizeEmail(email)
      : null,
    createdBy: ownerId,
    expiresAt: expiresAt ?? null,
  })
  return token
}

function usable(rawToken: string) {
  return and(
    eq(invites.tokenHash, hashToken(rawToken)),
    isNull(invites.usedAt),
    or(isNull(invites.expiresAt), gt(invites.expiresAt, new Date().toISOString())),
  )
}

export async function getInvite(db: Db, rawToken: string): Promise<Invite | null> {
  return (await db.select().from(invites).where(usable(rawToken)))[0] ?? null
}

// Whoever redeems it becomes a guest of whoever made it
export async function redeemInvite(db: Db, rawToken: string, email: string): Promise<User | null> {
  const address = normalizeEmail(email)
  return db.transaction(async (tx) => {
    const [invite] = await tx.select({ id: invites.id, createdBy: invites.createdBy }).from(invites).where(usable(rawToken))
    if (!invite)
      return null

    const user = (await tx.select().from(users).where(eq(users.email, address)))[0]
      ?? (await tx.insert(users).values({ email: address }).returning())[0]

    await tx.update(invites)
      .set({
        usedAt: new Date().toISOString(),
        usedBy: user.id,
      })
      .where(eq(invites.id, invite.id))

    if (user.id !== invite.createdBy)
      await tx.insert(guests).values({ ownerId: invite.createdBy, guestId: user.id }).onConflictDoNothing()

    return user
  })
}
