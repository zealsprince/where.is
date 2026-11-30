import type { RequestHandler } from './$types'
import { error, redirect } from '@sveltejs/kit'
import { createT } from '#lib/i18n/index.ts'
import { backTo } from '#lib/server/redirects.ts'
import { setThemeCookie } from '#lib/server/theme.ts'
import { isTheme } from '#lib/theme.ts'

// Only a browser without scripts gets here. With them the switch in the header changes the theme on the spot
export const POST: RequestHandler = async ({ request, cookies, locals, url }) => {
  const theme = (await request.formData()).get('theme')
  if (!isTheme(theme))
    error(400, createT(locals.locale)('errors.invalidTheme'))

  setThemeCookie(cookies, theme)
  redirect(303, backTo(request.headers.get('referer'), url.origin))
}
