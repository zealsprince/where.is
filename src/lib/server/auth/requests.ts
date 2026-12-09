import type { Db } from '../db/client.ts'
import type { User } from '../db/schema.ts'
import type { Actor } from '../policy.ts'
import { and, eq, ne } from 'drizzle-orm'
import { accessRequests, guests, users } from '../db/schema.ts'
import { requestsEditableBy } from '../policy.ts'
import { normalizeEmail } from './login.ts'

// Says whether this is the first that owner hears from that address. Asking again only brings the same request up to date
export async function upsertAccessRequest(db: Db, ownerId: number, email: string, message: string | null) {
  const address = normalizeEmail(email)
  const createdAt = new Date().toISOString()

  return db.transaction(async (tx) => {
    const [known] = await tx.update(accessRequests)
      .set({ message, createdAt })
      .where(and(eq(accessRequests.ownerId, ownerId), eq(accessRequests.email, address)))
      .returning({ id: accessRequests.id })
    if (known)
      return false

    await tx.insert(accessRequests).values({
      ownerId,
      email: address,
      message,
      createdAt,
    })
    return true
  })
}

// Letting them in makes them my guest
export async function approveRequest(db: Db, actor: Actor, id: number): Promise<User | null> {
  return db.transaction(async (tx) => {
    const [request] = await tx.update(accessRequests)
      .set({
        status: 'approved',
        decidedAt: new Date().toISOString(),
      })
      .where(and(eq(accessRequests.id, id), requestsEditableBy(actor)))
      .returning({ email: accessRequests.email, ownerId: accessRequests.ownerId })
    if (!request)
      return null

    const user = (await tx.select().from(users).where(eq(users.email, request.email)))[0]
      ?? (await tx.insert(users).values({ email: request.email }).returning())[0]

    if (user.id !== request.ownerId)
      await tx.insert(guests).values({ ownerId: request.ownerId, guestId: user.id }).onConflictDoNothing()

    return user
  })
}

// Only one I've answered. A denied address that's forgotten can knock again
export async function forgetRequest(db: Db, actor: Actor, id: number) {
  return (await db.delete(accessRequests)
    .where(and(eq(accessRequests.id, id), requestsEditableBy(actor), ne(accessRequests.status, 'pending')))
    .returning({ id: accessRequests.id }))
    .length > 0
}

export async function denyRequest(db: Db, actor: Actor, id: number) {
  await db.update(accessRequests)
    .set({
      status: 'denied',
      decidedAt: new Date().toISOString(),
    })
    .where(and(eq(accessRequests.id, id), requestsEditableBy(actor)))
}
