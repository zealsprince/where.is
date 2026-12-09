import type { Db } from '../db/client.ts'
import { and, eq, ne } from 'drizzle-orm'
import { users } from '../db/schema.ts'
import { normalizeEmail } from './login.ts'

export async function ensureOwner(db: Db, email: string) {
  const address = normalizeEmail(email)
  return db.transaction(async (tx) => {
    // There's only ever one owner, so a changed OWNER_EMAIL hands the role over
    await tx.update(users)
      .set({ role: 'guest' })
      .where(and(eq(users.role, 'owner'), ne(users.email, address)))

    const [row] = await tx.insert(users)
      .values({ email: address, role: 'owner' })
      .onConflictDoUpdate({
        target: users.email,
        set: { role: 'owner' },
      })
      .returning()
    return row
  })
}
