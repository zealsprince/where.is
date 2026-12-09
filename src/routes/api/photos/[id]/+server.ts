import type { RequestHandler } from './$types'
import { Buffer } from 'node:buffer'
import { json } from '@sveltejs/kit'
import { actor, endpoint, found, noContent, notFound, patch, pathId, PHOTO_FIELDS, photoById, readBody, readForm } from '#lib/server/api.ts'
import { db } from '#lib/server/db/index.ts'
import { deletePhoto, replacePhoto, updatePhoto } from '#lib/server/photos.ts'
import { storage } from '#lib/server/storage/index.ts'
import { ValidationError } from '#lib/server/trips.ts'

export const PATCH: RequestHandler = endpoint(async ({ params, request, locals }) => {
  const me = actor(locals)
  const photo = await photoById(me, pathId(params.id))
  const input = patch(photo, await readBody(request), PHOTO_FIELDS)

  return json(found(await updatePhoto(db, me, photo.id, input)))
})

// A new image for the photo, sent as multipart form data in a field called photo. Everything else about it stays
export const PUT: RequestHandler = endpoint(async ({ params, request, locals }) => {
  const me = actor(locals)
  const photo = await photoById(me, pathId(params.id))
  const { form } = await readForm(request)
  const file = form.get('photo')
  if (!(file instanceof File) || !file.size)
    throw new ValidationError('errors.photosRequired')

  return json(found(await replacePhoto(db, me, storage, photo.id, {
    buffer: Buffer.from(await file.arrayBuffer()),
    type: file.type,
    name: file.name,
  })))
})

export const DELETE: RequestHandler = endpoint(async ({ params, locals }) => {
  if (!await deletePhoto(db, actor(locals), storage, pathId(params.id)))
    notFound()

  return noContent()
})
