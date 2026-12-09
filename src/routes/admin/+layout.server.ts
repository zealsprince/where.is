import type { LayoutServerLoad } from './$types'
import { and, count, eq } from 'drizzle-orm'
import { admin } from '#lib/server/auth/guard.ts'
import { db } from '#lib/server/db/index.ts'
import { accessRequests, users } from '#lib/server/db/schema.ts'
import { canManageTravellers, canRenameSpace, canRunOutbox, canRunSite, canUseAdmin, canViewAs, requestsEditableBy } from '#lib/server/policy.ts'
import { spaceParamFor } from '#lib/server/spaces.ts'
import { waitingSuggestions } from '#lib/server/suggestions.ts'

export const load: LayoutServerLoad = async ({ locals, route }) => {
  // Only a trip's own admin page lets in someone without an admin, a co-owner of that trip, and it asks the trip
  // itself. They get the page and none of the tabs to the rest. Anywhere else this is the admin's 404
  if (route.id === '/admin/trips/[id]' && !canUseAdmin(locals.user)) {
    return {
      desk: false,
      part: 'space' as const,
      settings: false,
      pendingRequests: 0,
      pendingSuggestions: 0,
      pendingSpaces: 0,
      space: undefined,
      site: {
        outbox: false,
        viewAs: false,
        travellers: false,
      },
    }
  }

  const user = admin(locals)

  return {
    desk: true,
    // Which half of the admin this page is in: my own space, or the site's. With spaces off there's only the one
    part: route.id?.startsWith('/admin/site') && canRunSite(user)
      ? 'site' as const
      : 'space' as const,
    // The page about the space itself: a traveller's handle and deleting it, or how much my own holds
    settings: canRenameSpace(user) || canRunSite(user),
    // Shown on the nav, so someone knocking gets seen from any admin page
    pendingRequests: (await db.select({
      total: count(),
    }).from(accessRequests).where(and(requestsEditableBy(user), eq(accessRequests.status, 'pending'))))[0]?.total ?? 0,
    // The same for a place a guest has put forward
    pendingSuggestions: await waitingSuggestions(db, user),
    // Someone asking me for a space of their own
    pendingSpaces: canManageTravellers(user)
      ? (await db.select({
          total: count(),
        }).from(users).where(eq(users.space, 'requested')))[0]?.total ?? 0
      : 0,
    // Where my own pages are, for the links back to them. Nothing for mine at the root, an @handle anywhere else
    space: await spaceParamFor(db, user.id),
    // What's the site's and not anyone's own, for showing only. The pages behind them ask the policy again
    site: {
      outbox: canRunOutbox(user),
      viewAs: canViewAs(user),
      travellers: canManageTravellers(user),
    },
  }
}
