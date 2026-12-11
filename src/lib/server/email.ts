import type { Locale } from '#lib/i18n/index.ts'
import type { Db } from './db/client.ts'
import type { Letter } from './letter.ts'
import { EMAIL_FROM, ORIGIN, RESEND_API_KEY } from '$app/env/private'
import { eq } from 'drizzle-orm'
import { Resend } from 'resend'
import { createT, DEFAULT_LOCALE, formatDate } from '#lib/i18n/index.ts'
import { issueLoginToken } from './auth/login.ts'
import { users } from './db/schema.ts'
import { letterHtml, letterText } from './letter.ts'
import { allow } from './ratelimit.ts'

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

// next is a path on this site to land on after signing in, already through safeNext
export async function sendLoginLink(db: Db, email: string, locale: Locale, welcome = false, next: string | null = null) {
  const kind = welcome
    ? 'welcome'
    : 'login'

  return sendLink(email, locale, kind, await issueLoginToken(db, email), next)
}

const HOUR_MS = 60 * 60 * 1000

// A sign-up link goes to an address nobody has shown is theirs, so whoever fills in the form decides who gets mail.
// The form's own limit counts per network. These hold an hour however many networks it comes from: a few to any one
// address, and not many more to everyone at once
const SIGN_UPS_PER_ADDRESS = 3
const SIGN_UPS_IN_ALL = 30

// To an address with no account, while sign-ups are open. The link makes the account when it's used. Past the limits
// nothing is sent and the form says what it always says
export async function sendSignUpLink(db: Db, email: string, locale: Locale, next: string | null = null) {
  if (!allow(`signup:${email}`, SIGN_UPS_PER_ADDRESS, HOUR_MS) || !allow('signup', SIGN_UPS_IN_ALL, HOUR_MS))
    return

  return sendLink(email, locale, 'signUp', await issueLoginToken(db, email, true), next)
}

function sendLink(email: string, locale: Locale, kind: 'login' | 'welcome' | 'signUp', token: string, next: string | null) {
  const t = createT(locale)

  return sendEmail(letterEmail(email, t(`email.${kind}.subject`), {
    locale,
    intro: t(`email.${kind}.intro`),
    action: {
      label: t(`email.${kind}.button`),
      url: `${ORIGIN}/login/verify?token=${token}${next
        ? `&next=${encodeURIComponent(next)}`
        : ''}`,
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
          date: formatDate(locale, expiresAt),
        })
      : t('email.invite.note'),
  }))
}

// Anyone can fill in the request form, so anyone can make this send. The requests all still land in the admin.
// What's capped is how many times an hour my own inbox hears about them
const NOTICES_PER_HOUR = 6

// To whoever was asked: me, or the traveller whose space the request came from
export async function sendRequestNotice(db: Db, ownerId: number, email: string, message: string | null) {
  const [owner] = await db.select().from(users).where(eq(users.id, ownerId))
  if (!owner || !allow('notice:request', NOTICES_PER_HOUR, HOUR_MS))
    return

  const locale = owner.locale ?? DEFAULT_LOCALE
  const t = createT(locale)

  return sendEmail(letterEmail(owner.email, t('email.request.subject'), {
    locale,
    name: owner.name,
    intro: t('email.request.intro', { email }),
    quote: message,
    action: {
      label: t('email.request.button'),
      url: `${ORIGIN}/admin/requests`,
    },
    signature: 'where.is',
  }))
}
