import type { RequestHandler } from './$types'
import { json } from '@sveltejs/kit'
import { today } from '#lib/itinerary.ts'
import { admin } from '#lib/server/auth/guard.ts'
import { db } from '#lib/server/db/index.ts'
import { spaceExport } from '#lib/server/export.ts'

// Everything in the space of whoever is signed in to the admin, as a download. Only ever their own: the export asks
// the policy for what they keep, and nothing here names anyone else
export const GET: RequestHandler = async ({ locals }) => {
  const user = admin(locals)
  const everything = await spaceExport(db, user)
  const name = user.handle
    ? `where-is-${user.handle}-${today(new Date())}.json`
    : `where-is-${today(new Date())}.json`

  return json(everything, {
    headers: {
      'content-disposition': `attachment; filename="${name}"`,
      'cache-control': 'no-store',
    },
  })
}
