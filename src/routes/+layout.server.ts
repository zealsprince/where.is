import type { LayoutServerLoad } from './$types'

export const load: LayoutServerLoad = ({ locals }) => {
  const { user } = locals
  return {
    user: user
      ? { email: user.email, name: user.name, role: user.role }
      : null,
  }
}
