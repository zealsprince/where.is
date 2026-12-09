import type { LayoutServerLoad } from './$types'
import { LETTER_COOKIE } from '#lib/letter.ts'
import { canUseAdmin, isSiteOwner } from '#lib/server/policy.ts'

export const load: LayoutServerLoad = ({ locals, cookies }) => {
  const { user, locale, viewingAs, theme } = locals

  // The letter opens by itself for someone who hasn't read it yet. Never for me, I wrote it
  const unread = user
    ? !isSiteOwner(user) && !user.letterReadAt
    : !cookies.get(LETTER_COOKIE)

  return {
    locale,
    viewingAs,
    theme,
    unread,
    user: user
      ? {
          email: user.email,
          name: user.name,
          role: user.role,
          // For display only. Every action asks the policy again on the server
          owner: isSiteOwner(user),
          admin: canUseAdmin(user),
        }
      : null,
  }
}
