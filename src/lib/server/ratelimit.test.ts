import { describe, expect, it } from 'vitest'
import { allow, allowSubmission, network } from './ratelimit.ts'

describe('allow', () => {
  it('lets the first hits through and stops at the limit', () => {
    const key = `test:${Math.random()}`
    expect(allow(key, 2, 1000)).toBe(true)
    expect(allow(key, 2, 1000)).toBe(true)
    expect(allow(key, 2, 1000)).toBe(false)
  })
})

describe('network', () => {
  it('leaves a v4 address as it is', () => {
    expect(network('203.0.113.1')).toBe('203.0.113.1')
    expect(network('::ffff:203.0.113.1')).toBe('::ffff:203.0.113.1')
  })

  it('keeps the network half of a v6 address, however it is written', () => {
    expect(network('2001:db8:12:34:aaaa:bbbb:cccc:dddd')).toBe('2001:db8:12:34::/64')
    expect(network('2001:0db8:0012:0034::1')).toBe('2001:db8:12:34::/64')
    expect(network('2001:db8::1')).toBe('2001:db8:0:0::/64')
    expect(network('::1')).toBe('0:0:0:0::/64')
  })

  it('passes on anything it cannot read', () => {
    expect(network('unknown')).toBe('unknown')
  })
})

describe('allowSubmission', () => {
  it('counts every address in a v6 network as one sender', () => {
    const email = `owner-${Math.random()}@example.com`
    for (let i = 0; i < 5; i++)
      expect(allowSubmission(`2001:db8:99:1::${i + 1}`, email)).toBe(true)
    expect(allowSubmission('2001:db8:99:1::ffff', email)).toBe(false)
    expect(allowSubmission('2001:db8:99:2::1', email)).toBe(true)
  })

  it('limits an address per IP, so one IP cannot lock another out', () => {
    const email = `owner-${Math.random()}@example.com`
    for (let i = 0; i < 5; i++)
      expect(allowSubmission('203.0.113.1', email)).toBe(true)
    expect(allowSubmission('203.0.113.1', email)).toBe(false)
    expect(allowSubmission('203.0.113.2', email)).toBe(true)
  })
})
