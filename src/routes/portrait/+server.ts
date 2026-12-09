import type { RequestHandler } from './$types'
import { error } from '@sveltejs/kit'
import { createT } from '#lib/i18n/index.ts'
import { db } from '#lib/server/db/index.ts'
import { PORTRAIT_KEY, portraitStamp } from '#lib/server/portrait.ts'
import { storage } from '#lib/server/storage/index.ts'

// My passport photo, which anyone who sees the home page sees. The page asks for it with its stamp in the query, so a
// changed photo is a new URL and this one can be cached for good
export const GET: RequestHandler = async ({ locals }) => {
  const file = await portraitStamp(db) && await storage.get(PORTRAIT_KEY)
  if (!file)
    error(404, createT(locals.locale)('errors.notFound'))

  return new Response(file.body as BodyInit, {
    headers: {
      'content-type': 'image/webp',
      'cache-control': 'public, max-age=31536000, immutable',
    },
  })
}
