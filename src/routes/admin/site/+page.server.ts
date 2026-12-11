import type { PageServerLoad } from './$types'
import { count, inArray } from 'drizzle-orm'
import { siteDesk } from '#lib/server/auth/guard.ts'
import { db } from '#lib/server/db/index.ts'
import { trips } from '#lib/server/db/schema.ts'
import { outboxTally } from '#lib/server/notifications.ts'
import { storageRoom } from '#lib/server/photos.ts'
import { signUpsOpen, spacesMode } from '#lib/server/policy.ts'
import { listTravellers, spaceParamFor } from '#lib/server/spaces.ts'
import { spaceParam } from '#lib/spaces.ts'

export const load: PageServerLoad = async ({ locals }) => {
  const user = siteDesk(locals)
  const { travellers, others } = await listTravellers(db, user)
  const held = travellers.filter(row => row.space !== 'requested')

  // Every space there is, mine first, with how many trips it holds and how full it is
  const ids = [
    user.id,
    ...held.map(row => row.id),
  ]
  const tripCounts = new Map((await db.select({
    ownerId: trips.ownerId,
    total: count(),
  })
    .from(trips)
    .where(inArray(trips.ownerId, ids))
    .groupBy(trips.ownerId))
    .map(row => [row.ownerId, row.total]))
  const mine = await storageRoom(db, user.id)
  const address = await spaceParamFor(db, user.id) ?? null

  return {
    mode: spacesMode(),
    address,
    spaces: [
      {
        id: user.id,
        name: user.name,
        handle: user.handle,
        address,
        state: 'site' as const,
        trips: tripCounts.get(user.id) ?? 0,
        storage: { used: mine.used, limit: mine.limit },
      },
      ...held.map(row => ({
        id: row.id,
        name: row.name,
        handle: row.handle,
        address: row.handle && spaceParam(row.handle),
        state: row.space === 'closed'
          ? 'closed' as const
          : 'active' as const,
        trips: tripCounts.get(row.id) ?? 0,
        storage: row.storage,
      })),
    ],
    asking: travellers.length - held.length,
    outbox: await outboxTally(db, user),
    signUps: {
      open: await signUpsOpen(db),
      accounts: [
        ...travellers,
        ...others,
      ].filter(row => row.signedUpAt !== null).length,
    },
  }
}
