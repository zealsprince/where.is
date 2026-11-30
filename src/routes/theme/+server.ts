import type { RequestHandler } from './$types'
import { error, redirect } from '@sveltejs/kit'
import { createT } from '#lib/i18n/index.ts'
import { backTo } from '#lib/server/redirects.ts'
import { clearThemeCookie, setThemeCookie } from '#lib/server/theme.ts'
import { isTheme } from '#lib/theme.ts'

export const POST: RequestHandler = async ({ request, cookies, locals, url }) => {
  const theme = (await request.formData()).get('theme')

  // auto hands the choice back to the reader's system
  if (theme === 'auto')
    clearThemeCookie(cookies)
  else if (isTheme(theme))
    setThemeCookie(cookies, theme)
  else
    error(400, createT(locals.locale)('errors.invalidTheme'))

  redirect(303, backTo(request.headers.get('referer'), url.origin))
}
