import type { RequestHandler } from './$types'
import { json } from '@sveltejs/kit'
import { endpoint, found, noContent, notFound, patch, pathId, PHOTO_FIELDS, photoById, readBody } from '#lib/server/api.ts'
import { db } from '#lib/server/db/index.ts'
import { deletePhoto, updatePhoto } from '#lib/server/photos.ts'
import { storage } from '#lib/server/storage/index.ts'

export const PATCH: RequestHandler = endpoint(async ({ params, request }) => {
  const photo = photoById(pathId(params.id))
  const input = patch(photo, await readBody(request), PHOTO_FIELDS)

  return json(found(updatePhoto(db, photo.id, input)))
})

export const DELETE: RequestHandler = endpoint(async ({ params }) => {
  if (!await deletePhoto(db, storage, pathId(params.id)))
    notFound()

  return noContent()
})
