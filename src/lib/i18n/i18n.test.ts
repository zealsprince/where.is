import { describe, expect, it } from 'vitest'
import { de } from './de.ts'
import { en } from './en.ts'
import { createT, formatDate, formatDateRange, formatRelative } from './index.ts'

function keys(messages: object, prefix = ''): string[] {
  return Object.entries(messages).flatMap(([key, value]) =>
    typeof value === 'string'
      ? [`${prefix}${key}`]
      : keys(value as object, `${prefix}${key}.`))
}

describe('t', () => {
  it('looks up nested keys per locale', () => {
    expect(createT('en')('nav.signIn')).toBe('Sign in')
    expect(createT('de')('nav.signIn')).toBe('Anmelden')
  })

  it('fills placeholders and leaves unknown ones alone', () => {
    const t = createT('en')
    expect(t('admin.invites.usedBy', { who: 'sam@example.com', date: 'Oct 1, 2026' }))
      .toBe('Used by sam@example.com on Oct 1, 2026')
    expect(t('admin.invites.usedBy', { who: 'sam' })).toBe('Used by sam on {date}')
  })
})

describe('messages', () => {
  it('has the same keys in en and de', () => {
    expect(keys(de).sort()).toEqual(keys(en).sort())
  })

  it('has no empty strings', () => {
    for (const locale of [en, de]) {
      for (const key of keys(locale)) {
        const value = key.split('.').reduce<unknown>((node, part) => (node as Record<string, unknown>)[part], locale)
        expect(value, key).not.toBe('')
      }
    }
  })
})

describe('dates', () => {
  it('formats ISO dates without shifting the day', () => {
    expect(formatDate('en', '2026-01-01')).toBe('Jan 1, 2026')
    expect(formatDate('de', '2026-12-31')).toBe('31.12.2026')
  })

  it('formats a single day once', () => {
    expect(formatDateRange('en', '2026-05-02', '2026-05-02')).toBe('May 2, 2026')
    expect(formatDateRange('de', '2026-05-02', '2026-05-02')).toBe('02.05.2026')
  })

  it('formats open-ended ranges as the known date', () => {
    expect(formatDateRange('en', '2026-05-02', null)).toBe('May 2, 2026')
    expect(formatDateRange('de', '2026-05-02', null)).toBe('02.05.2026')
    expect(formatDateRange('en', null, '2026-05-09')).toBe('May 9, 2026')
    expect(formatDateRange('de', null, null)).toBe('')
  })

  it('formats normal ranges', () => {
    expect(formatDateRange('en', '2026-05-02', '2026-05-09')).toBe('May 2, 2026 to May 9, 2026')
    expect(formatDateRange('de', '2026-05-02', '2026-05-09')).toBe('02.05.2026 bis 09.05.2026')
  })
})

describe('formatRelative', () => {
  const now = '2026-05-10T12:00:00Z'

  it('picks the largest unit that fits', () => {
    expect(formatRelative('en', '2026-05-10T11:55:00Z', now)).toBe('5 minutes ago')
    expect(formatRelative('en', '2026-05-10T09:00:00Z', now)).toBe('3 hours ago')
    expect(formatRelative('en', '2026-05-09T12:00:00Z', now)).toBe('yesterday')
    expect(formatRelative('en', '2026-05-07T12:00:00Z', now)).toBe('3 days ago')
    expect(formatRelative('en', '2026-04-26T12:00:00Z', now)).toBe('2 weeks ago')
    expect(formatRelative('en', '2026-02-09T12:00:00Z', now)).toBe('3 months ago')
  })

  it('speaks German', () => {
    expect(formatRelative('de', '2026-05-10T11:55:00Z', now)).toBe('vor 5 Minuten')
    expect(formatRelative('de', '2026-05-09T12:00:00Z', now)).toBe('gestern')
    expect(formatRelative('de', '2026-05-07T12:00:00Z', now)).toBe('vor 3 Tagen')
    expect(formatRelative('de', '2026-02-09T12:00:00Z', now)).toBe('vor 3 Monaten')
  })
})
