import { describe, expect, it } from 'vitest'
import { countryCode } from './countries.ts'

describe('countryCode', () => {
  it('knows a country by its English and its German name', () => {
    expect(countryCode('Georgia')).toBe('ge')
    expect(countryCode('Georgien')).toBe('ge')
    expect(countryCode('Portugal')).toBe('pt')
    expect(countryCode('Vereinigtes Königreich')).toBe('gb')
  })

  it('reads past case, accents, punctuation and stray spaces', () => {
    expect(countryCode('  FINLAND ')).toBe('fi')
    expect(countryCode('Côte d\'Ivoire')).toBe('ci')
    expect(countryCode('Cote d’Ivoire')).toBe('ci')
    expect(countryCode('Bosnia and Herzegovina')).toBe('ba')
    expect(countryCode('Bosnia & Herzegovina')).toBe('ba')
  })

  it('knows the names maps and people use', () => {
    expect(countryCode('USA')).toBe('us')
    expect(countryCode('United States')).toBe('us')
    expect(countryCode('UK')).toBe('gb')
    expect(countryCode('Scotland')).toBe('gb-sct')
    expect(countryCode('Turkey')).toBe('tr')
    expect(countryCode('Türkiye')).toBe('tr')
    expect(countryCode('Czech Republic')).toBe('cz')
    expect(countryCode('Czechia')).toBe('cz')
    expect(countryCode('The Netherlands')).toBe('nl')
    expect(countryCode('Burma')).toBe('mm')
    expect(countryCode('Myanmar')).toBe('mm')
    expect(countryCode('Hong Kong')).toBe('hk')
  })

  it('has nothing for a place it does not know, or for no place at all', () => {
    expect(countryCode('Narnia')).toBeNull()
    expect(countryCode('')).toBeNull()
    expect(countryCode(null)).toBeNull()
    expect(countryCode(undefined)).toBeNull()
  })
})
