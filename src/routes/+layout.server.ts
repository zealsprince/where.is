import type { LayoutServerLoad } from './$types'

export const load: LayoutServerLoad = ({ locals }) => {
  const { user, locale } = locals
  return {
    locale,
    user: user
      ? { email: user.email, name: user.name, role: user.role }
      : null,
  }
}
