import type { RequestHandler } from './$types'
import { Buffer } from 'node:buffer'
import { json } from '@sveltejs/kit'
import { actor, endpoint, found, noContent, notFound, patch, pathId, PHOTO_DETAIL_FIELDS, PHOTO_FIELDS, photoById, readBody, readForm } from '#lib/server/api.ts'
import { db } from '#lib/server/db/index.ts'
import { deletePhoto, replacePhoto, updatePhoto } from '#lib/server/photos.ts'
import { storage } from '#lib/server/storage/index.ts'
import { ValidationError } from '#lib/server/trips.ts'

export const PATCH: RequestHandler = endpoint(async ({ params, request, locals }) => {
  const me = actor(locals)
  const photo = await photoById(me, pathId(params.id))
  const body = await readBody(request)
  const input = patch(photo, body, PHOTO_FIELDS)

  // The position and time only change when the body names one of them. Whichever it leaves out stays as it was
  const details = PHOTO_DETAIL_FIELDS.some(name => Object.hasOwn(body, name))
    ? patch({
        lat: photo.exif?.lat ?? null,
        lng: photo.exif?.lng ?? null,
        takenAt: photo.takenAt,
        clear: null,
      }, body, PHOTO_DETAIL_FIELDS)
    : undefined

  return json(found(await updatePhoto(db, me, photo.id, input, details)))
})

// A new image for the photo, sent as multipart form data in a field called photo. Everything else about it stays.
// A metadata field says what the new file may add to it, as on upload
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
  }, String(form.get('metadata') ?? ''))))
})

export const DELETE: RequestHandler = endpoint(async ({ params, locals }) => {
  if (!await deletePhoto(db, actor(locals), storage, pathId(params.id)))
    notFound()

  return noContent()
})
