import type { Db } from '../db/client.ts'
import type { User } from '../db/schema.ts'
import { and, eq, ne } from 'drizzle-orm'
import { accessRequests, users } from '../db/schema.ts'
import { normalizeEmail } from './login.ts'

// Says whether this is the first I hear from that address. Asking again only brings the same request up to date
export function upsertAccessRequest(db: Db, email: string, message: string | null) {
  const address = normalizeEmail(email)
  const createdAt = new Date().toISOString()

  return db.transaction((tx) => {
    const known = tx.update(accessRequests)
      .set({ message, createdAt })
      .where(eq(accessRequests.email, address))
      .returning({ id: accessRequests.id })
      .get()
    if (known)
      return false

    tx.insert(accessRequests).values({ email: address, message, createdAt }).run()
    return true
  })
}

export function approveRequest(db: Db, id: number): User | null {
  return db.transaction((tx) => {
    const request = tx.update(accessRequests)
      .set({
        status: 'approved',
        decidedAt: new Date().toISOString(),
      })
      .where(eq(accessRequests.id, id))
      .returning({ email: accessRequests.email })
      .get()
    if (!request)
      return null

    return tx.select().from(users).where(eq(users.email, request.email)).get()
      ?? tx.insert(users).values({ email: request.email }).returning().get()
  })
}

// Only one I've answered. A denied address that's forgotten can knock again
export function forgetRequest(db: Db, id: number) {
  return db.delete(accessRequests)
    .where(and(eq(accessRequests.id, id), ne(accessRequests.status, 'pending')))
    .returning({ id: accessRequests.id })
    .all()
    .length > 0
}

export function denyRequest(db: Db, id: number) {
  db.update(accessRequests)
    .set({
      status: 'denied',
      decidedAt: new Date().toISOString(),
    })
    .where(eq(accessRequests.id, id))
    .run()
}
