import type { RequestHandler } from './$types'
import { resolve } from '$app/paths'
import { redirect } from '@sveltejs/kit'

// The travellers moved into the site's half of the admin. An old bookmark still gets there, past the same admin gate
export const GET: RequestHandler = () => redirect(301, resolve('/admin/site/travellers'))
