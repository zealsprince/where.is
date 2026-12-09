import type { RequestHandler } from './$types'
import { error, redirect } from '@sveltejs/kit'
import { createT } from '#lib/i18n/index.ts'
import { clearViewAs, isView, setViewAs } from '#lib/server/auth/preview.ts'
import { canViewAs } from '#lib/server/policy.ts'

// The hook leaves this route alone, so locals.user here is really me even while I'm looking as someone else
export const POST: RequestHandler = async ({ request, cookies, locals }) => {
  if (!canViewAs(locals.user))
    error(404, createT(locals.locale)('errors.notFound'))

  const view = (await request.formData()).get('as')
  if (isView(view))
    setViewAs(cookies, view)
  else
    clearViewAs(cookies)

  redirect(303, '/')
}
