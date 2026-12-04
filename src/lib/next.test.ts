import { describe, expect, it } from 'vitest'
import { loginPath, safeNext } from './next.ts'

describe('safeNext', () => {
  it('keeps a path on this site with its query', () => {
    expect(safeNext('/trips/iceland-cruise-2023')).toBe('/trips/iceland-cruise-2023')
    expect(safeNext('/?trip=harz-2024&year=2024')).toBe('/?trip=harz-2024&year=2024')
  })

  it('drops anything that leaves the site', () => {
    expect(safeNext('https://example.com/')).toBeNull()
    expect(safeNext('//example.com/')).toBeNull()
    expect(safeNext('/\\example.com')).toBeNull()
    expect(safeNext('/\t/example.com')).toBeNull()
    expect(safeNext('javascript:alert(1)')).toBeNull()
  })

  it('drops the sign-in pages and nothing at all', () => {
    expect(safeNext('/login')).toBeNull()
    expect(safeNext('/login/verify?token=abc')).toBeNull()
    expect(safeNext('')).toBeNull()
    expect(safeNext(null)).toBeNull()
  })
})

describe('loginPath', () => {
  it('carries the way back', () => {
    expect(loginPath('/trips/harz-2024')).toBe('/login?next=%2Ftrips%2Fharz-2024')
    expect(loginPath('/trips/harz-2024', true)).toBe('/login?request&next=%2Ftrips%2Fharz-2024')
  })

  it('leaves it off for home or a bad path', () => {
    expect(loginPath('/')).toBe('/login')
    expect(loginPath('//example.com')).toBe('/login')
    expect(loginPath(null, true)).toBe('/login?request')
  })
})
