import type { Actions, PageServerLoad } from './$types'
import { siteDesk } from '#lib/server/auth/guard.ts'
import { setSignUps } from '#lib/server/auth/signups.ts'
import { db } from '#lib/server/db/index.ts'
import { savedOrRefused } from '#lib/server/form.ts'
import { defaultStorageLimit, signUpsOpen, spacesMode } from '#lib/server/policy.ts'
import { setSiteHandle } from '#lib/server/spaces.ts'
import { normalizeHandle } from '#lib/spaces.ts'

export const load: PageServerLoad = async ({ locals }) => {
  const user = siteDesk(locals)

  return {
    handle: user.handle ?? null,
    // Set in the environment and read once at boot, so only shown here
    mode: spacesMode(),
    storageLimit: defaultStorageLimit(),
    signUps: await signUpsOpen(db),
  }
}

export const actions: Actions = {
  // Picking one moves my space to /@handle and puts the landing at the root. Empty moves it back
  handle: async ({ request, locals }) => {
    const user = siteDesk(locals)
    const handle = normalizeHandle(String((await request.formData()).get('handle') ?? ''))
    return savedOrRefused(locals.locale, 'handle', { handle }, () => setSiteHandle(db, user, handle))
  },
  // Anyone with an email may make an account, or only those I let in. Flipped here, no restart
  signUps: async ({ request, locals }) => {
    const user = siteDesk(locals)
    const open = (await request.formData()).get('signUps') === 'open'
    return savedOrRefused(locals.locale, 'signUps', {}, () => setSignUps(db, user, open))
  },
}
