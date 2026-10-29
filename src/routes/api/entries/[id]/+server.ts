import type { RequestHandler } from './$types'
import { json } from '@sveltejs/kit'
import { endpoint, ENTRY_FIELDS, entryById, found, noContent, notFound, patch, pathId, readBody } from '#lib/server/api.ts'
import { db } from '#lib/server/db/index.ts'
import { deleteJournalEntry, updateJournalEntry } from '#lib/server/trips.ts'

export const PATCH: RequestHandler = endpoint(async ({ params, request }) => {
  const entry = entryById(pathId(params.id))
  const input = patch(entry, await readBody(request), ENTRY_FIELDS)

  return json(found(updateJournalEntry(db, entry.id, input)))
})

export const DELETE: RequestHandler = endpoint(({ params }) => {
  if (!deleteJournalEntry(db, pathId(params.id)))
    notFound()

  return noContent()
})
