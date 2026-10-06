import type { Db } from './db/client.ts'
import { EMAIL_FROM, RESEND_API_KEY } from '$app/env/private'
import { Resend } from 'resend'
import { issueLoginToken } from './auth/login.ts'

interface Email {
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

export function sendLoginLink(db: Db, email: string, origin: string, welcome = false) {
  const token = issueLoginToken(db, email)
  const link = `${origin}/login/verify?token=${token}`

  if (welcome) {
    return sendEmail({
      to: email,
      subject: 'You\'re in',
      text: `Hey,\n\nYou're on the list, so you can see where I've been and where I'm headed. Here's your link to sign in:\n\n${link}\n\nIt works once and expires in 15 minutes.\n\nAndy\n`,
    })
  }

  return sendEmail({
    to: email,
    subject: 'Your sign-in link',
    text: `Hey,\n\nHere's your link to sign in:\n\n${link}\n\nIt works once and expires in 15 minutes. If you didn't ask for it, just ignore this.\n\nAndy\n`,
  })
}
