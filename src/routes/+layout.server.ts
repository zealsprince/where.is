import type { LayoutServerLoad } from './$types'

export const load: LayoutServerLoad = ({ locals, depends }) => {
  const { user, locale, viewingAs, theme } = locals

  // The switch in the header asks for just this again after it has set the cookie
  depends('app:theme')

  return {
    locale,
    viewingAs,
    theme,
    user: user
      ? { email: user.email, name: user.name, role: user.role }
      : null,
  }
}
