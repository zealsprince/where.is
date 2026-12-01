import type { LayoutServerLoad } from './$types'
import { error } from '@sveltejs/kit'
import { count, eq } from 'drizzle-orm'
import { createT } from '#lib/i18n/index.ts'
import { db } from '#lib/server/db/index.ts'
import { accessRequests } from '#lib/server/db/schema.ts'
import { waitingSuggestions } from '#lib/server/suggestions.ts'

// The hook already gates /admin on the route id, this catches a future hole in it
export const load: LayoutServerLoad = ({ locals }) => {
  if (locals.user?.role !== 'owner')
    error(404, createT(locals.locale)('errors.notFound'))

  return {
    // Shown on the nav, so someone knocking gets seen from any admin page
    pendingRequests: db.select({
      total: count(),
    }).from(accessRequests).where(eq(accessRequests.status, 'pending')).get()?.total ?? 0,
    // The same for a place a guest has put forward
    pendingSuggestions: waitingSuggestions(db),
  }
}
