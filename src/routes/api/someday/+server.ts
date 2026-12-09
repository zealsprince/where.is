import type { RequestHandler } from './$types'
import { json } from '@sveltejs/kit'
import { created, DESTINATION_FIELDS, endpoint, pick, readBody } from '#lib/server/api.ts'
import { createDestinationCommand } from '#lib/server/commands.ts'
import { db } from '#lib/server/db/index.ts'
import { listDestinations } from '#lib/server/destinations.ts'

export const GET: RequestHandler = async () => {
  return json(await listDestinations(db))
}

export const POST: RequestHandler = endpoint(async ({ request }) => {
  const input = pick(await readBody(request), DESTINATION_FIELDS)

  const { destination, geocodeFailed } = await createDestinationCommand(db, input)
  return created({ ...destination, geocodeFailed })
})
