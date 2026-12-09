import type { Actions, PageServerLoad } from './$types'
import { error, fail } from '@sveltejs/kit'
import { createT } from '#lib/i18n/index.ts'
import { admin } from '#lib/server/auth/guard.ts'
import { db } from '#lib/server/db/index.ts'
import { attempt } from '#lib/server/form.ts'
import { canManageTravellers, spacesMode } from '#lib/server/policy.ts'
import { approveSpace, closeSpace, denySpace, giveSpace, listTravellers, reopenSpace } from '#lib/server/spaces.ts'
import { normalizeHandle } from '#lib/spaces.ts'

// Handing out spaces is mine, and the page isn't there while spaces are off
function site(locals: App.Locals) {
  const user = admin(locals)
  if (!canManageTravellers(user))
    error(404, createT(locals.locale)('errors.notFound'))
  return user
}

export const load: PageServerLoad = async ({ locals }) => {
  const user = site(locals)
  const { travellers, others } = await listTravellers(db, user)

  return {
    mode: spacesMode(),
    asking: travellers.filter(row => row.space === 'requested'),
    active: travellers.filter(row => row.space === 'active'),
    closed: travellers.filter(row => row.space === 'closed'),
    others,
  }
}

// One of these on a user who isn't in the state it expects changes nothing, the same as one naming nobody
async function decided(locals: App.Locals, form: FormData, write: (userId: number) => Promise<unknown>) {
  const id = Number(form.get('id'))
  if (!Number.isInteger(id) || !await write(id)) {
    return fail(404, {
      scope: `traveller-${form.get('id')}`,
      error: createT(locals.locale)('errors.travellerNotFound'),
    })
  }
  return { scope: `traveller-${id}`, saved: true }
}

export const actions: Actions = {
  give: async ({ request, locals }) => {
    const user = site(locals)
    const form = await request.formData()
    const values = {
      id: String(form.get('id') ?? ''),
      handle: normalizeHandle(String(form.get('handle') ?? '')),
    }

    const given = await attempt(locals.locale, 'give', values, () => giveSpace(db, user, Number(values.id), values.handle))
    if (!given.ok)
      return given.failure
    if (!given.result) {
      return fail(404, {
        scope: 'give',
        ...values,
        error: createT(locals.locale)('errors.travellerNotFound'),
      })
    }
    return { scope: 'give', given: given.result.handle }
  },
  approve: async ({ request, locals }) => {
    const user = site(locals)
    return decided(locals, await request.formData(), id => approveSpace(db, user, id))
  },
  deny: async ({ request, locals }) => {
    const user = site(locals)
    return decided(locals, await request.formData(), id => denySpace(db, user, id))
  },
  close: async ({ request, locals }) => {
    const user = site(locals)
    return decided(locals, await request.formData(), id => closeSpace(db, user, id))
  },
  reopen: async ({ request, locals }) => {
    const user = site(locals)
    return decided(locals, await request.formData(), id => reopenSpace(db, user, id))
  },
}
