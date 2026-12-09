import type { Actions, PageServerLoad } from './$types'
import { resolve } from '$app/paths'
import { error, fail, redirect } from '@sveltejs/kit'
import { createT } from '#lib/i18n/index.ts'
import { signedIn } from '#lib/server/auth/guard.ts'
import { db } from '#lib/server/db/index.ts'
import { attempt } from '#lib/server/form.ts'
import { canAskForSpace, canOpenSpace, canRenameSpace, canWithdrawSpaceRequest, hasSpacePage, spacesOffered } from '#lib/server/policy.ts'
import { askForSpace, deleteSpace, openSpace, renameSpace, withdrawSpaceRequest } from '#lib/server/spaces.ts'
import { storage } from '#lib/server/storage/index.ts'
import { normalizeHandle } from '#lib/spaces.ts'

// Nobody but those the policy names gets this page at all, so under off it isn't there. Someone signed out is sent to
// sign in only while signing in could lead to a space
function reader(locals: App.Locals) {
  if (!locals.user && !spacesOffered())
    error(404, createT(locals.locale)('errors.notFound'))

  const user = signedIn(locals)
  if (!hasSpacePage(user))
    error(404, createT(locals.locale)('errors.notFound'))
  return user
}

export const load: PageServerLoad = async ({ locals }) => {
  const user = reader(locals)

  return {
    handle: user.handle,
    traveller: canRenameSpace(user),
    waiting: canWithdrawSpaceRequest(user),
    ask: canAskForSpace(user),
    open: canOpenSpace(user),
  }
}

// Each of these asks the policy itself, through spaces.ts, and comes back empty when it says no
async function handled(locals: App.Locals, form: FormData, write: (handle: string) => Promise<unknown>) {
  const handle = normalizeHandle(String(form.get('handle') ?? ''))
  const done = await attempt(locals.locale, 'space', { handle }, () => write(handle))
  if (!done.ok)
    return done.failure
  if (!done.result) {
    return fail(403, {
      scope: 'space',
      handle,
      error: createT(locals.locale)('errors.spaceRefused'),
    })
  }
  return { scope: 'space', saved: true }
}

export const actions: Actions = {
  ask: async ({ request, locals }) => {
    const user = reader(locals)
    return handled(locals, await request.formData(), handle => askForSpace(db, user, handle))
  },
  open: async ({ request, locals }) => {
    const user = reader(locals)
    return handled(locals, await request.formData(), handle => openSpace(db, user, handle))
  },
  rename: async ({ request, locals }) => {
    const user = reader(locals)
    return handled(locals, await request.formData(), handle => renameSpace(db, user, handle))
  },
  withdraw: async ({ locals }) => {
    await withdrawSpaceRequest(db, reader(locals))
  },
  // Only ever their own: the id is theirs, and deleteSpace asks the policy again with the handle typed back
  delete: async ({ request, locals }) => {
    const user = reader(locals)
    const typed = String((await request.formData()).get('handle') ?? '')

    const deleted = await attempt(locals.locale, 'delete', {}, () => deleteSpace(db, user, storage, user.id, typed))
    if (!deleted.ok)
      return deleted.failure
    if (!deleted.result) {
      return fail(403, {
        scope: 'delete',
        error: createT(locals.locale)('errors.spaceRefused'),
      })
    }

    // Their space is gone, and with it this page unless they could start another. Their passport is still theirs
    redirect(303, resolve('/me'))
  },
}
