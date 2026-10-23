import type { LayoutServerLoad } from './$types'
import { error } from '@sveltejs/kit'
import { createT } from '#lib/i18n/index.ts'

// The hook already gates /admin on the route id, this catches a future hole in it
export const load: LayoutServerLoad = ({ locals }) => {
  if (locals.user?.role !== 'owner')
    error(404, createT(locals.locale)('errors.notFound'))
  return {}
}
