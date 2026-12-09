import type { LayoutServerLoad } from './$types'
import { and, count, eq } from 'drizzle-orm'
import { admin } from '#lib/server/auth/guard.ts'
import { db } from '#lib/server/db/index.ts'
import { accessRequests } from '#lib/server/db/schema.ts'
import { requestsEditableBy } from '#lib/server/policy.ts'
import { waitingSuggestions } from '#lib/server/suggestions.ts'

export const load: LayoutServerLoad = async ({ locals }) => {
  const user = admin(locals)

  return {
    // Shown on the nav, so someone knocking gets seen from any admin page
    pendingRequests: (await db.select({
      total: count(),
    }).from(accessRequests).where(and(requestsEditableBy(user), eq(accessRequests.status, 'pending'))))[0]?.total ?? 0,
    // The same for a place a guest has put forward
    pendingSuggestions: await waitingSuggestions(db, user),
  }
}
