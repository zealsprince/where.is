import type { Locale } from '#lib/i18n/index.ts'
import { createT } from '#lib/i18n/index.ts'

export interface LetterLink {
  label: string
  url: string
}

export interface LetterSection {
  title: string
  lines: { text: string, detail?: string | null }[]
  link: LetterLink
}

// One description of an email, written out twice: as plain text and as a postcard for clients that show HTML
export interface Letter {
  locale: Locale
  // The guest's name when I've given them one, for the greeting
  name?: string | null
  intro: string
  // Someone else's words, set apart from mine
  quote?: string | null
  sections?: LetterSection[]
  action?: LetterLink
  note?: string
  footer?: LetterLink[]
  // Who it's from, when that isn't me: a notice the site sends to me can't be signed with my own name
  signature?: string
}

function greeting({ locale, name }: Letter) {
  const t = createT(locale)
  return name
    ? t('email.greetingNamed', { name })
    : t('email.greeting')
}

export function letterText(letter: Letter) {
  const sections = (letter.sections ?? []).map(({ title, lines, link }) => [
    title,
    ...lines.map(({ text, detail }) => detail
      ? `- ${text}\n${detail.split('\n').map(part => `  ${part}`).join('\n')}`
      : `- ${text}`),
    link.url,
  ].join('\n'))

  const blocks = [
    greeting(letter),
    letter.intro,
    letter.quote?.split('\n').map(line => `> ${line}`).join('\n'),
    ...sections,
    letter.action?.url,
    letter.note,
    letter.footer?.map(({ label, url }) => `${label}: ${url}`).join('\n'),
    letter.signature ?? createT(letter.locale)('email.signature'),
  ]

  return `${blocks.filter(Boolean).join('\n\n')}\n`
}

// Everything in a letter is text I or a guest typed, so all of it gets escaped on its way into the markup
function escape(value: string) {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
}

// The site's colours, spelled out because mail clients don't read custom properties
const PAPER = '#f3ead8'
const CARD = '#fbf6ec'
const LINE = '#cdbfa3'
const INK = '#1f3a5f'
const SEPIA = '#6b4f3a'
const STAMP = '#b5402f'

const BODY = 'Georgia, \'Times New Roman\', serif'
const TYPE = '\'Courier New\', Courier, monospace'

// Airmail stripes along the top edge. Outlook can't draw the gradient and falls back to the solid red
const AIRMAIL = `background-color: ${STAMP}; background-image: repeating-linear-gradient(135deg, ${STAMP} 0 14px, ${CARD} 14px 28px, ${INK} 28px 42px, ${CARD} 42px 56px);`

const paragraph = (html: string, style = '') => `<p style="margin: 0 0 16px; ${style}">${html}</p>`

function anchor({ label, url }: LetterLink, style = '') {
  return `<a href="${escape(url)}" style="color: ${INK}; text-decoration-color: ${STAMP}; ${style}">${escape(label)}</a>`
}

function sectionHtml({ title, lines, link }: LetterSection) {
  const items = lines.map(({ text, detail }) => {
    const note = detail
      ? `<br><span style="color: ${SEPIA};">${escape(detail).replaceAll('\n', '<br>')}</span>`
      : ''
    return `<li style="margin: 0 0 4px;">${escape(text)}${note}</li>`
  })

  return [
    `<h2 style="margin: 24px 0 6px; font-family: ${TYPE}; font-size: 18px; font-weight: normal;">${escape(title)}</h2>`,
    `<ul style="margin: 0 0 8px; padding-left: 20px;">${items.join('')}</ul>`,
    paragraph(anchor(link), `font-family: ${TYPE}; font-size: 14px;`),
  ].join('\n')
}

export function letterHtml(letter: Letter) {
  const t = createT(letter.locale)

  const button = letter.action
    ? paragraph(anchor(letter.action, `display: inline-block; padding: 10px 18px; border: 1.5px solid ${INK}; border-radius: 3px; font-family: ${TYPE}; text-decoration: none;`), 'margin: 24px 0;')
    : ''

  const footer = letter.footer?.length
    ? `<tr><td style="padding: 14px 28px; border-top: 2px dashed ${LINE}; font-family: ${TYPE}; font-size: 13px; line-height: 1.6;">${letter.footer.map(link => anchor(link, `color: ${SEPIA};`)).join('<br>')}</td></tr>`
    : ''

  const message = [
    paragraph(escape(greeting(letter))),
    paragraph(escape(letter.intro)),
    letter.quote
      ? `<blockquote style="margin: 0 0 16px; padding: 2px 0 2px 14px; border-left: 2px dashed ${LINE}; color: ${SEPIA};">${escape(letter.quote).replaceAll('\n', '<br>')}</blockquote>`
      : '',
    ...(letter.sections ?? []).map(sectionHtml),
    button,
    letter.note
      ? paragraph(escape(letter.note), `color: ${SEPIA}; font-size: 14px;`)
      : '',
    paragraph(escape(letter.signature ?? t('email.signature')), `margin: 24px 0 0; font-family: ${TYPE};`),
  ].filter(Boolean).join('\n')

  return `<!doctype html>
<html lang="${letter.locale}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
</head>
<body style="margin: 0; padding: 24px 12px; background-color: ${PAPER};">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
<tr><td align="center">
<table role="presentation" width="560" cellpadding="0" cellspacing="0" border="0" style="width: 100%; max-width: 560px; border: 1px solid ${LINE}; background-color: ${CARD};">
<tr><td style="height: 10px; font-size: 0; line-height: 0; ${AIRMAIL}">&nbsp;</td></tr>
<tr><td style="padding: 28px 28px 24px; color: ${INK}; font-family: ${BODY}; font-size: 16px; line-height: 1.55;">
${message}
</td></tr>
${footer}
</table>
</td></tr>
</table>
</body>
</html>
`
}
