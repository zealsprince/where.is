import type { RequestHandler } from './$types'
import { json } from '@sveltejs/kit'

export const GET: RequestHandler = ({ locals }) => {
  const { id, email, role } = locals.user!
  return json({ id, email, role })
}
