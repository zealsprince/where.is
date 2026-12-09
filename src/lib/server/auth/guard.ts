import { resolve } from '$app/paths'
import { error, redirect } from '@sveltejs/kit'
import { createT } from '#lib/i18n/index.ts'
import { canUseAdmin } from '../policy.ts'

// The reader behind a request that needs one, or off to sign in
export function signedIn(locals: App.Locals) {
  if (!locals.user)
    redirect(303, resolve('/login'))
  return locals.user
}

// Whoever is working in the admin. The hook already turns everyone else away on the route id, this catches a future
// hole in it and hands the actions someone to act as
export function admin(locals: App.Locals) {
  const user = locals.user
  if (!canUseAdmin(user))
    error(404, createT(locals.locale)('errors.notFound'))
  return user
}
