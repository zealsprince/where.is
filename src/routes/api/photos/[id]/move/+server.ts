import type { RequestHandler } from './$types'
import { json } from '@sveltejs/kit'
import { direction, endpoint, pathId, photoById, readBody } from '#lib/server/api.ts'
import { db } from '#lib/server/db/index.ts'
import { movePhoto } from '#lib/server/photos.ts'

export const POST: RequestHandler = endpoint(async ({ params, request }) => {
  const photo = await photoById(pathId(params.id))

  await movePhoto(db, photo.id, direction(await readBody(request)))
  return json(await photoById(photo.id))
})
