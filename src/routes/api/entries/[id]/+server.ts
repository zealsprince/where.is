import type { RequestHandler } from './$types'
import { json } from '@sveltejs/kit'
import { actor, endpoint, ENTRY_FIELDS, entryById, found, noContent, notFound, patch, pathId, readBody } from '#lib/server/api.ts'
import { db } from '#lib/server/db/index.ts'
import { deleteJournalEntry, updateJournalEntry } from '#lib/server/trips.ts'

export const PATCH: RequestHandler = endpoint(async ({ params, request, locals }) => {
  const me = actor(locals)
  const entry = await entryById(me, pathId(params.id))
  const input = patch(entry, await readBody(request), ENTRY_FIELDS)

  return json(found(await updateJournalEntry(db, me, entry.id, input)))
})

export const DELETE: RequestHandler = endpoint(async ({ params, locals }) => {
  if (!await deleteJournalEntry(db, actor(locals), pathId(params.id)))
    notFound()

  return noContent()
})
