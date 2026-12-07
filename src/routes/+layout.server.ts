import type { LayoutServerLoad } from './$types'
import { LETTER_COOKIE } from '#lib/letter.ts'

export const load: LayoutServerLoad = ({ locals, cookies }) => {
  const { user, locale, viewingAs, theme } = locals

  // The letter opens by itself for someone who hasn't read it yet. Never for me, I wrote it
  const unread = user
    ? user.role !== 'owner' && !user.letterReadAt
    : !cookies.get(LETTER_COOKIE)

  return {
    locale,
    viewingAs,
    theme,
    unread,
    user: user
      ? { email: user.email, name: user.name, role: user.role }
      : null,
  }
}
