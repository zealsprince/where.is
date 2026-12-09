import type { Actions, PageServerLoad } from './$types'
import { ORIGIN } from '$app/env/private'
import { fail } from '@sveltejs/kit'
import { and, desc, eq, isNull } from 'drizzle-orm'
import { createT, isLocale } from '#lib/i18n/index.ts'
import { DAY_MS } from '#lib/itinerary.ts'
import { admin } from '#lib/server/auth/guard.ts'
import { createInvite } from '#lib/server/auth/invites.ts'
import { isEmail, normalizeEmail } from '#lib/server/auth/login.ts'
import { db } from '#lib/server/db/index.ts'
import { invites, users } from '#lib/server/db/schema.ts'
import { sendInvite } from '#lib/server/email.ts'
import { invitesEditableBy } from '#lib/server/policy.ts'

export const load: PageServerLoad = async ({ locals }) => {
  const user = admin(locals)

  return {
    invites: await db.select({
      id: invites.id,
      note: invites.note,
      email: invites.email,
      createdAt: invites.createdAt,
      expiresAt: invites.expiresAt,
      usedAt: invites.usedAt,
      usedBy: users.email,
    })
      .from(invites)
      .leftJoin(users, eq(users.id, invites.usedBy))
      .where(invitesEditableBy(user))
      .orderBy(desc(invites.createdAt)),
    now: new Date().toISOString(),
  }
}

export const actions: Actions = {
  create: async ({ request, locals }) => {
    const t = createT(locals.locale)
    const user = admin(locals)

    const form = await request.formData()
    const note = String(form.get('note') ?? '').trim() || null
    const days = String(form.get('days') ?? '').trim()
    const email = normalizeEmail(String(form.get('email') ?? ''))

    // The language is the reader's, which I know and the site can't
    const language = form.get('locale')
    const locale = isLocale(language)
      ? language
      : locals.locale
    const values = { note, days, email, locale }

    if (email && !isEmail(email)) {
      return fail(400, {
        ...values,
        error: t('errors.invalidEmail'),
      })
    }

    let expiresAt: string | null = null
    if (days) {
      const count = Number(days)
      if (!Number.isInteger(count) || count < 1) {
        return fail(400, {
          ...values,
          error: t('errors.invalidDays'),
        })
      }
      expiresAt = new Date(Date.now() + count * DAY_MS).toISOString()
    }

    const token = await createInvite(db, user.id, note, expiresAt, email || null)
    const inviteUrl = `${ORIGIN}/invite/${token}`
    if (!email)
      return { inviteUrl }

    // The invite exists either way. If the email doesn't go out, the link is still mine to pass on
    const { error: failure } = await sendInvite(email, locale, token, expiresAt)
    return failure
      ? {
          inviteUrl,
          sendFailed: { email, error: failure.message },
        }
      : { sentTo: email }
  },
  revoke: async ({ request, locals }) => {
    const form = await request.formData()
    const id = Number(form.get('id'))
    await db.update(invites)
      .set({
        expiresAt: new Date().toISOString(),
      })
      .where(and(eq(invites.id, id), invitesEditableBy(admin(locals)), isNull(invites.usedAt)))
  },
}
