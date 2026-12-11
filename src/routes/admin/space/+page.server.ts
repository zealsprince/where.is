import type { Actions, PageServerLoad } from './$types'
import { resolve } from '$app/paths'
import { error, fail, redirect } from '@sveltejs/kit'
import { createT } from '#lib/i18n/index.ts'
import { admin } from '#lib/server/auth/guard.ts'
import { db } from '#lib/server/db/index.ts'
import { attempt, fields, savedOrRefused } from '#lib/server/form.ts'
import { storageRoom } from '#lib/server/photos.ts'
import { canRenameSpace, canRunSite, hasSpaceSettings, spaceVisibilityOf } from '#lib/server/policy.ts'
import { deleteSpace, renameSpace, setSpaceVisibility, spaceParamFor } from '#lib/server/spaces.ts'
import { storage } from '#lib/server/storage/index.ts'
import { normalizeHandle } from '#lib/spaces.ts'

// The space itself, for whoever keeps one: who sees their home and their Someday list, how full it is, and a
// traveller's handle and deleting it. Mine can't be deleted and its handle is the site's business
function keeper(locals: App.Locals) {
  const user = admin(locals)
  if (!hasSpaceSettings(user))
    error(404, createT(locals.locale)('errors.notFound'))
  return user
}

export const load: PageServerLoad = async ({ locals }) => {
  const user = keeper(locals)

  return {
    handle: user.handle ?? null,
    address: await spaceParamFor(db, user.id) ?? null,
    traveller: canRenameSpace(user),
    // The site's settings, where my own address is set, only exist while there are spaces
    site: canRunSite(user),
    room: await storageRoom(db, user.id),
    shownTo: await spaceVisibilityOf(db, user.id),
  }
}

export const actions: Actions = {
  shownTo: async ({ request, locals }) => {
    const user = keeper(locals)
    const values = fields(await request.formData(), ['homes', 'someday'])
    return savedOrRefused(locals.locale, 'shownTo', values, () => setSpaceVisibility(db, user, values))
  },
  rename: async ({ request, locals }) => {
    const user = keeper(locals)
    const handle = normalizeHandle(String((await request.formData()).get('handle') ?? ''))
    return savedOrRefused(locals.locale, 'space', { handle }, () => renameSpace(db, user, handle))
  },
  // Only ever their own: the id is theirs, and deleteSpace asks the policy again with the handle typed back
  delete: async ({ request, locals }) => {
    const user = keeper(locals)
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

    // The admin went with the space. Their passport is still theirs
    redirect(303, resolve('/me'))
  },
}
