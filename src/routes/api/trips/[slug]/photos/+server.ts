import type { RequestHandler } from './$types'
import { json } from '@sveltejs/kit'
import { createT } from '#lib/i18n/index.ts'
import { actor, created, endpoint, found, notify, PHOTO_FIELDS, pick, readForm, tripBySlug } from '#lib/server/api.ts'
import { addPhotosCommand } from '#lib/server/commands.ts'
import { db } from '#lib/server/db/index.ts'
import { storage } from '#lib/server/storage/index.ts'
import { ValidationError } from '#lib/server/trips.ts'

const t = createT('en')

export const POST: RequestHandler = endpoint(async ({ params, request, locals }) => {
  const me = actor(locals)
  const trip = await tripBySlug(me, params.slug)
  const { form, body } = await readForm(request)
  const files = form.getAll('photos').filter((file): file is File => file instanceof File && file.size > 0)
  if (!files.length)
    throw new ValidationError('errors.photosRequired')

  const { added, failures } = found(await addPhotosCommand(db, me, storage, trip.id, files, pick(body, [...PHOTO_FIELDS, 'metadata']), {
    notify: notify(body.notify),
  }))
  const result = {
    added,
    failures: failures.map(({ name, key }) => ({
      name,
      error: key,
      message: t(key),
    })),
  }

  if (added)
    return created(result)

  const [first] = result.failures
  return json({ error: first.error, message: first.message, ...result }, { status: 400 })
})
