import type { Locale } from '#lib/i18n/index.ts'
import type { Db } from './db/client.ts'
import type { Letter } from './letter.ts'
import { EMAIL_FROM, ORIGIN, RESEND_API_KEY } from '$app/env/private'
import { Resend } from 'resend'
import { createT, formatDate } from '#lib/i18n/index.ts'
import { issueLoginToken } from './auth/login.ts'
import { letterHtml, letterText } from './letter.ts'

export interface Email {
  to: string
  subject: string
  text: string
  html?: string
  headers?: Record<string, string>
}

const resend = RESEND_API_KEY
  ? new Resend(RESEND_API_KEY)
  : null

export function letterEmail(to: string, subject: string, letter: Letter, headers?: Record<string, string>): Email {
  return {
    to,
    subject,
    text: letterText(letter),
    html: letterHtml(letter),
    headers,
  }
}

export async function sendEmail({ to, subject, text, html, headers }: Email) {
  if (!resend) {
    console.warn(`\n[email] to: ${to}\n[email] subject: ${subject}\n\n${text}\n`)
    return { data: null, error: null }
  }

  const { data, error } = await resend.emails.send({
    from: EMAIL_FROM,
    to,
    subject,
    text,
    html,
    headers,
  })
  if (error)
    console.error(`[email] couldn't send to ${to}: ${error.message}`)
  return { data, error }
}

export function sendLoginLink(db: Db, email: string, locale: Locale, welcome = false) {
  const token = issueLoginToken(db, email)
  const t = createT(locale)
  const kind = welcome
    ? 'welcome'
    : 'login'

  return sendEmail(letterEmail(email, t(`email.${kind}.subject`), {
    locale,
    intro: t(`email.${kind}.intro`),
    action: {
      label: t(`email.${kind}.button`),
      url: `${ORIGIN}/login/verify?token=${token}`,
    },
    note: t(`email.${kind}.note`),
  }))
}

// The link is the invite itself. It reached their inbox, so opening it is all the proof a sign-in link asks for too
export function sendInvite(email: string, locale: Locale, token: string, expiresAt: string | null) {
  const t = createT(locale)

  return sendEmail(letterEmail(email, t('email.invite.subject'), {
    locale,
    intro: t('email.invite.intro'),
    action: {
      label: t('email.invite.button'),
      url: `${ORIGIN}/invite/${token}`,
    },
    note: expiresAt
      ? t('email.invite.noteUntil', {
          date: formatDate(locale, expiresAt.slice(0, 10)),
        })
      : t('email.invite.note'),
  }))
}
