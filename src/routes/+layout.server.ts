import type { LayoutServerLoad } from './$types'
import { LETTER_COOKIE } from '#lib/letter.ts'
import { canManageTravellers, canUseAdmin, isSiteOwner, sharesSite } from '#lib/server/policy.ts'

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
          // With spaces on my own pages are Settings and the site's are Admin. On a site that's mine alone it's all Admin
          settings: canUseAdmin(user) && sharesSite(),
          site: canManageTravellers(user),
        }
      : null,
  }
}
