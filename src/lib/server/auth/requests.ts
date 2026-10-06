import type { Db } from '../db/client.ts'
import type { User } from '../db/schema.ts'
import { eq } from 'drizzle-orm'
import { accessRequests, users } from '../db/schema.ts'
import { normalizeEmail } from './login.ts'

export function upsertAccessRequest(db: Db, email: string, message: string | null) {
  const createdAt = new Date().toISOString()
  db.insert(accessRequests)
    .values({
      email: normalizeEmail(email),
      message,
      createdAt,
    })
    .onConflictDoUpdate({
      target: accessRequests.email,
      set: { message, createdAt },
    })
    .run()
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

export function denyRequest(db: Db, id: number) {
  db.update(accessRequests)
    .set({
      status: 'denied',
      decidedAt: new Date().toISOString(),
    })
    .where(eq(accessRequests.id, id))
    .run()
}
