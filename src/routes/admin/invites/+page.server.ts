import type { Actions, PageServerLoad } from './$types'
import { ORIGIN } from '$app/env/private'
import { error, fail } from '@sveltejs/kit'
import { and, desc, eq, isNull } from 'drizzle-orm'
import { createT } from '#lib/i18n/index.ts'
import { createInvite } from '#lib/server/auth/invites.ts'
import { db } from '#lib/server/db/index.ts'
import { invites, users } from '#lib/server/db/schema.ts'

const DAY_MS = 24 * 60 * 60 * 1000

export const load: PageServerLoad = () => {
  return {
    invites: db.select({
      id: invites.id,
      note: invites.note,
      createdAt: invites.createdAt,
      expiresAt: invites.expiresAt,
      usedAt: invites.usedAt,
      usedBy: users.email,
    })
      .from(invites)
      .leftJoin(users, eq(users.id, invites.usedBy))
      .orderBy(desc(invites.createdAt))
      .all(),
    now: new Date().toISOString(),
  }
}

export const actions: Actions = {
  create: async ({ request, locals }) => {
    const t = createT(locals.locale)
    if (!locals.user)
      error(404, t('errors.notFound'))

    const form = await request.formData()
    const note = String(form.get('note') ?? '').trim() || null
    const days = String(form.get('days') ?? '').trim()

    let expiresAt: string | null = null
    if (days) {
      const count = Number(days)
      if (!Number.isInteger(count) || count < 1) {
        return fail(400, {
          note,
          days,
          error: t('errors.invalidDays'),
        })
      }
      expiresAt = new Date(Date.now() + count * DAY_MS).toISOString()
    }

    const token = createInvite(db, locals.user.id, note, expiresAt)
    return { inviteUrl: `${ORIGIN}/invite/${token}` }
  },
  revoke: async ({ request }) => {
    const form = await request.formData()
    const id = Number(form.get('id'))
    db.update(invites)
      .set({
        expiresAt: new Date().toISOString(),
      })
      .where(and(eq(invites.id, id), isNull(invites.usedAt)))
      .run()
  },
}
