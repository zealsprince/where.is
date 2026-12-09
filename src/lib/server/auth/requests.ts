import type { Db } from '../db/client.ts'
import type { User } from '../db/schema.ts'
import { and, eq, ne } from 'drizzle-orm'
import { accessRequests, users } from '../db/schema.ts'
import { normalizeEmail } from './login.ts'

// Says whether this is the first I hear from that address. Asking again only brings the same request up to date
export async function upsertAccessRequest(db: Db, email: string, message: string | null) {
  const address = normalizeEmail(email)
  const createdAt = new Date().toISOString()

  return db.transaction(async (tx) => {
    const [known] = await tx.update(accessRequests)
      .set({ message, createdAt })
      .where(eq(accessRequests.email, address))
      .returning({ id: accessRequests.id })
    if (known)
      return false

    await tx.insert(accessRequests).values({ email: address, message, createdAt })
    return true
  })
}

export async function approveRequest(db: Db, id: number): Promise<User | null> {
  return db.transaction(async (tx) => {
    const [request] = await tx.update(accessRequests)
      .set({
        status: 'approved',
        decidedAt: new Date().toISOString(),
      })
      .where(eq(accessRequests.id, id))
      .returning({ email: accessRequests.email })
    if (!request)
      return null

    return (await tx.select().from(users).where(eq(users.email, request.email)))[0]
      ?? (await tx.insert(users).values({ email: request.email }).returning())[0]
  })
}

// Only one I've answered. A denied address that's forgotten can knock again
export async function forgetRequest(db: Db, id: number) {
  return (await db.delete(accessRequests)
    .where(and(eq(accessRequests.id, id), ne(accessRequests.status, 'pending')))
    .returning({ id: accessRequests.id }))
    .length > 0
}

export async function denyRequest(db: Db, id: number) {
  await db.update(accessRequests)
    .set({
      status: 'denied',
      decidedAt: new Date().toISOString(),
    })
    .where(eq(accessRequests.id, id))
}
