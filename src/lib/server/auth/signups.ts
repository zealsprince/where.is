import type { Db } from '../db/client.ts'
import type { Actor } from '../policy.ts'
import { and, eq } from 'drizzle-orm'
import { accessRequests, invites, loginTokens, siteSettings, users } from '../db/schema.ts'
import { accountsRemovableBy, canSetSignUps, SITE_SETTINGS_ROW } from '../policy.ts'

// Whether an email with no account gets a link that makes one. Only ever written here, only ever read by the policy
export async function setSignUps(db: Db, actor: Actor, open: boolean) {
  if (!canSetSignUps(actor))
    return undefined

  return (await db.insert(siteSettings)
    .values({ id: SITE_SETTINGS_ROW, signUps: open })
    .onConflictDoUpdate({
      target: siteSettings.id,
      set: { signUps: open },
    })
    .returning())[0]
}

// An account someone made for themselves, gone with everything that hangs off it: sessions, keys, follows, being
// anyone's guest or on anyone's trip all go with the row. What only names it by address goes first
export async function removeAccount(db: Db, actor: Actor, userId: number) {
  return db.transaction(async (tx) => {
    const [target] = await tx.select({ id: users.id, email: users.email, name: users.name })
      .from(users)
      .where(and(eq(users.id, userId), accountsRemovableBy(actor)))
    if (!target)
      return undefined

    await tx.update(invites).set({ usedBy: null }).where(eq(invites.usedBy, target.id))
    await tx.delete(accessRequests).where(eq(accessRequests.email, target.email))
    await tx.delete(loginTokens).where(eq(loginTokens.email, target.email))
    await tx.delete(users).where(and(eq(users.id, target.id), accountsRemovableBy(actor)))
    return target
  })
}
