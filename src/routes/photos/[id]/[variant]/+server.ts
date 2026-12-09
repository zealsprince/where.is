import type { RequestHandler } from './$types'
import { error } from '@sveltejs/kit'
import { and, eq } from 'drizzle-orm'
import { createT } from '#lib/i18n/index.ts'
import { db } from '#lib/server/db/index.ts'
import { photos, trips } from '#lib/server/db/schema.ts'
import { isVariant, photoKey, photoType } from '#lib/server/photos.ts'
import { photosReadableBy, tripsReadableBy } from '#lib/server/policy.ts'
import { storage, usesS3 } from '#lib/server/storage/index.ts'

export const GET: RequestHandler = async ({ params, locals }) => {
  function notFound(): never {
    error(404, createT(locals.locale)('errors.notFound'))
  }

  const id = Number(params.id)
  if (!Number.isInteger(id) || !isVariant(params.variant))
    notFound()

  const [photo] = await db.select({ id: photos.id, tripId: photos.tripId, hdr: photos.hdr })
    .from(photos)
    .innerJoin(trips, eq(trips.id, photos.tripId))
    .where(and(eq(photos.id, id), tripsReadableBy(locals.user), photosReadableBy(locals.user)))
  if (!photo)
    notFound()

  const key = photoKey(photo, params.variant)
  // A plain redirect so the response can carry no-store, the signed URL is short lived anyway
  if (usesS3) {
    return new Response(null, {
      status: 302,
      headers: {
        'location': await storage.url(key),
        'cache-control': 'no-store',
      },
    })
  }

  const file = await storage.get(key)
  if (!file)
    notFound()

  return new Response(file.body as BodyInit, {
    headers: {
      'content-type': photoType(photo, params.variant),
      'cache-control': 'private, max-age=300',
    },
  })
}
