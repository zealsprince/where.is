import type { Messages } from './en.ts'
import { de } from './de.ts'
import { en } from './en.ts'

export type Locale = 'en' | 'de'

export const LOCALES: readonly Locale[] = ['en', 'de']

export const DEFAULT_LOCALE: Locale = 'en'

export const messages: Record<Locale, Messages> = { en, de }

type Leaves<T, Prefix extends string = ''> = {
  [K in keyof T & string]: T[K] extends string
    ? `${Prefix}${K}`
    : Leaves<T[K], `${Prefix}${K}.`>
}[keyof T & string]

export type MessageKey = Leaves<Messages>

export type Params = Record<string, string | number>

export type Translate = (key: MessageKey, params?: Params) => string

export function isLocale(value: unknown): value is Locale {
  return typeof value === 'string' && (LOCALES as readonly string[]).includes(value)
}

export function interpolate(template: string, params: Params = {}) {
  return template.replace(/\{(\w+)\}/g, (match, name: string) =>
    name in params
      ? String(params[name])
      : match)
}

export function createT(locale: Locale): Translate {
  return (key, params) => {
    let value: unknown = messages[locale]
    for (const part of key.split('.'))
      value = (value as Record<string, unknown>)[part]
    return interpolate(value as string, params)
  }
}

// DB dates are plain YYYY-MM-DD, so they're formatted as UTC to keep the day from shifting. A full timestamp is
// taken by the day it starts with, the way the database wrote it
export function formatDate(locale: Locale, iso: string) {
  const [year, month, day] = iso.slice(0, 10).split('-').map(Number)
  return new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeZone: 'UTC' })
    .format(new Date(Date.UTC(year, month - 1, day)))
}

export function formatDateRange(locale: Locale, start: string | null, end: string | null) {
  if (!start) {
    return end
      ? formatDate(locale, end)
      : ''
  }
  if (!end || end === start)
    return formatDate(locale, start)
  return createT(locale)('dates.range', {
    start: formatDate(locale, start),
    end: formatDate(locale, end),
  })
}

const UNITS: [Intl.RelativeTimeFormatUnit, number][] = [
  ['month', 30 * 24 * 60 * 60],
  ['week', 7 * 24 * 60 * 60],
  ['day', 24 * 60 * 60],
  ['hour', 60 * 60],
  ['minute', 60],
]

// The largest unit that fits, so "3 days ago" and "yesterday" rather than "72 hours ago"
export function formatRelative(locale: Locale, iso: string, now: Date | string = new Date()) {
  const seconds = (new Date(iso).getTime() - new Date(now).getTime()) / 1000
  const [unit, size] = UNITS.find(([, size]) => Math.abs(seconds) >= size) ?? UNITS.at(-1)!
  return new Intl.RelativeTimeFormat(locale, { numeric: 'auto' }).format(Math.round(seconds / size), unit)
}
