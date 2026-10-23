import { describe, expect, it } from 'vitest'
import { allow, allowSubmission } from './ratelimit.ts'

describe('allow', () => {
  it('lets the first hits through and stops at the limit', () => {
    const key = `test:${Math.random()}`
    expect(allow(key, 2, 1000)).toBe(true)
    expect(allow(key, 2, 1000)).toBe(true)
    expect(allow(key, 2, 1000)).toBe(false)
  })
})

describe('allowSubmission', () => {
  it('limits an address per IP, so one IP cannot lock another out', () => {
    const email = `owner-${Math.random()}@example.com`
    for (let i = 0; i < 5; i++)
      expect(allowSubmission('203.0.113.1', email)).toBe(true)
    expect(allowSubmission('203.0.113.1', email)).toBe(false)
    expect(allowSubmission('203.0.113.2', email)).toBe(true)
  })
})
