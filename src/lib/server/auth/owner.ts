import type { Column } from 'drizzle-orm'
import type { Db } from '../db/client.ts'
import { and, asc, eq, inArray, isNull, ne, or } from 'drizzle-orm'
import { accessRequests, destinations, guests, homes, invites, suggestions, trips, users } from '../db/schema.ts'
import { normalizeEmail } from './login.ts'

type Tx = Parameters<Parameters<Db['transaction']>[0]>[0]

export async function ensureOwner(db: Db, email: string) {
  const address = normalizeEmail(email)
  return db.transaction(async (tx) => {
    // There's only ever one owner, so a changed OWNER_EMAIL hands the role over
    const demoted = (await tx.update(users)
      .set({ role: 'guest' })
      .where(and(eq(users.role, 'owner'), ne(users.email, address)))
      .returning({ id: users.id }))
      .map(user => user.id)

    const [row] = await tx.insert(users)
      .values({ email: address, role: 'owner' })
      .onConflictDoUpdate({
        target: users.email,
        set: { role: 'owner' },
      })
      .returning()

    await handOver(tx, demoted, row.id)
    return row
  })
}

// With the role goes everything the old owner kept, so the site looks the same to the new one as it did before. So does
// any row nobody owns: SQLite lets a null owner through, and its migration finds none when no owner had signed up yet
async function handOver(tx: Tx, from: number[], to: number) {
  const previous = (column: Column) => from.length
    ? or(isNull(column), inArray(column, from))
    : isNull(column)

  await tx.update(trips).set({ ownerId: to }).where(previous(trips.ownerId))
  await tx.update(destinations).set({ ownerId: to }).where(previous(destinations.ownerId))
  await tx.update(homes).set({ ownerId: to }).where(previous(homes.ownerId))
  await tx.update(accessRequests).set({ ownerId: to }).where(previous(accessRequests.ownerId))
  await tx.update(suggestions).set({ ownerId: to }).where(previous(suggestions.ownerId))
  if (!from.length)
    return

  await tx.update(invites).set({ createdBy: to }).where(inArray(invites.createdBy, from))

  // Their guests become mine, and so do they. Nobody is their own guest
  const moving = await tx.select({ guestId: guests.guestId }).from(guests).where(inArray(guests.ownerId, from))
  await tx.delete(guests).where(inArray(guests.ownerId, from))

  const guestIds = new Set([
    ...moving.map(row => row.guestId),
    ...from,
  ])
  guestIds.delete(to)
  if (guestIds.size) {
    await tx.insert(guests)
      .values([...guestIds].map(guestId => ({ ownerId: to, guestId })))
      .onConflictDoNothing()
  }
}

// Whoever runs the site, the person the home page, the login form and the suggestion box belong to
export async function siteOwner(db: Pick<Db, 'select'>) {
  return (await db.select().from(users).where(eq(users.role, 'owner')).orderBy(asc(users.id)).limit(1))[0]
}
