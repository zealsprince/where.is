import type { Locale } from '#lib/i18n/index.ts'
import type { Db } from './db/client.ts'
import { EMAIL_FROM, RESEND_API_KEY } from '$app/env/private'
import { Resend } from 'resend'
import { createT } from '#lib/i18n/index.ts'
import { issueLoginToken } from './auth/login.ts'

export interface Email {
  to: string
  subject: string
  text: string
}

const resend = RESEND_API_KEY
  ? new Resend(RESEND_API_KEY)
  : null

export async function sendEmail({ to, subject, text }: Email) {
  if (!resend) {
    console.warn(`\n[email] to: ${to}\n[email] subject: ${subject}\n\n${text}\n`)
    return { data: null, error: null }
  }

  const { data, error } = await resend.emails.send({ from: EMAIL_FROM, to, subject, text })
  if (error)
    console.error(`[email] couldn't send to ${to}: ${error.message}`)
  return { data, error }
}

export function sendLoginLink(db: Db, email: string, origin: string, locale: Locale, welcome = false) {
  const token = issueLoginToken(db, email)
  const link = `${origin}/login/verify?token=${token}`
  const t = createT(locale)
  const kind = welcome
    ? 'welcome'
    : 'login'

  return sendEmail({
    to: email,
    subject: t(`email.${kind}.subject`),
    text: t(`email.${kind}.body`, { link }),
  })
}
