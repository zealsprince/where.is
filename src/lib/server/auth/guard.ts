import { resolve } from '$app/paths'
import { redirect } from '@sveltejs/kit'

// The reader behind a request that needs one, or off to sign in
export function signedIn(locals: App.Locals) {
  if (!locals.user)
    redirect(303, resolve('/login'))
  return locals.user
}
