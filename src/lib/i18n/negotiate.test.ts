import { describe, expect, it } from 'vitest'
import { pickLocale } from './negotiate.ts'

describe('pickLocale', () => {
  it('falls back to en without a header', () => {
    expect(pickLocale(null)).toBe('en')
    expect(pickLocale('')).toBe('en')
  })

  it('maps de and its regions to de', () => {
    expect(pickLocale('de')).toBe('de')
    expect(pickLocale('de-DE')).toBe('de')
    expect(pickLocale('de-CH,de;q=0.9')).toBe('de')
  })

  it('picks the highest q-value it supports', () => {
    expect(pickLocale('en;q=0.5,de;q=0.8')).toBe('de')
    expect(pickLocale('fr-FR,fr;q=0.9,de;q=0.7,en;q=0.5')).toBe('de')
    expect(pickLocale('en-US,de;q=0.9')).toBe('en')
  })

  it('ignores ranges with q=0', () => {
    expect(pickLocale('de;q=0,en;q=0.1')).toBe('en')
  })

  it('falls back to en for unsupported or garbage headers', () => {
    expect(pickLocale('fr-FR,fr;q=0.9')).toBe('en')
    expect(pickLocale('*')).toBe('en')
    expect(pickLocale(';;,,q=?,de;q=abc')).toBe('en')
  })
})
