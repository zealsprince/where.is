import type { RequestHandler } from './$types'
import { json } from '@sveltejs/kit'
import { actor, direction, endpoint, pathId, photoById, readBody } from '#lib/server/api.ts'
import { db } from '#lib/server/db/index.ts'
import { movePhoto } from '#lib/server/photos.ts'

export const POST: RequestHandler = endpoint(async ({ params, request, locals }) => {
  const me = actor(locals)
  const photo = await photoById(me, pathId(params.id))

  await movePhoto(db, me, photo.id, direction(await readBody(request)))
  return json(await photoById(me, photo.id))
})
