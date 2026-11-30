import type { LayoutServerLoad } from './$types'

export const load: LayoutServerLoad = ({ locals }) => {
  const { user, locale, viewingAs, theme } = locals
  return {
    locale,
    viewingAs,
    theme,
    user: user
      ? { email: user.email, name: user.name, role: user.role }
      : null,
  }
}
