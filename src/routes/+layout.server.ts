import type { LayoutServerLoad } from './$types'

export const load: LayoutServerLoad = ({ locals }) => {
  const { user, locale, viewingAs } = locals
  return {
    locale,
    viewingAs,
    user: user
      ? { email: user.email, name: user.name, role: user.role }
      : null,
  }
}
