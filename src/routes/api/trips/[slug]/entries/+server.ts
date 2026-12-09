import type { RequestHandler } from './$types'
import { actor, created, endpoint, ENTRY_FIELDS, found, notify, pick, readBody, tripBySlug } from '#lib/server/api.ts'
import { addJournalEntryCommand } from '#lib/server/commands.ts'
import { db } from '#lib/server/db/index.ts'

export const POST: RequestHandler = endpoint(async ({ params, request, locals }) => {
  const me = actor(locals)
  const trip = await tripBySlug(me, params.slug)
  const body = await readBody(request)

  return created(found(await addJournalEntryCommand(db, me, trip.id, pick(body, ENTRY_FIELDS), {
    notify: notify(body.notify),
  })))
})
