import type { LayoutServerLoad } from './$types'
import { LETTER_COOKIE } from '#lib/letter.ts'
import { canManageTravellers, canUseAdmin, isSiteOwner, sharesSite } from '#lib/server/policy.ts'

export const load: LayoutServerLoad = ({ locals, cookies }) => {
  const { user, locale, viewingAs, theme } = locals

  // The letter opens by itself for someone who hasn't read it yet. Never for me, I wrote it. A browser that closed
  // it signed out doesn't get it again after signing in. A preview is my own browser, so its cookie says nothing
  // about the guest I'm looking as
  const closedHere = Boolean(cookies.get(LETTER_COOKIE))
  const unread = user
    ? !isSiteOwner(user) && !user.letterReadAt && (Boolean(viewingAs) || !closedHere)
    : !closedHere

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
