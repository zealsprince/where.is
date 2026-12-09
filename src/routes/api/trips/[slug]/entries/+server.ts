import type { RequestHandler } from './$types'
import { created, endpoint, ENTRY_FIELDS, notify, pick, readBody, tripBySlug } from '#lib/server/api.ts'
import { addJournalEntryCommand } from '#lib/server/commands.ts'
import { db } from '#lib/server/db/index.ts'

export const POST: RequestHandler = endpoint(async ({ params, request }) => {
  const trip = await tripBySlug(params.slug)
  const body = await readBody(request)

  return created(await addJournalEntryCommand(db, trip.id, pick(body, ENTRY_FIELDS), {
    notify: notify(body.notify),
  }))
})
