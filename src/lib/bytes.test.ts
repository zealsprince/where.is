import { describe, expect, it } from 'vitest'
import { exactBytes, formatBytes, parseBytes } from './bytes.ts'

describe('parseBytes', () => {
  it('reads sizes the way they get written', () => {
    expect(parseBytes('2 GB')).toBe(2 * 1024 ** 3)
    expect(parseBytes('500MB')).toBe(500 * 1024 ** 2)
    expect(parseBytes(' 1.5 gb ')).toBe(1.5 * 1024 ** 3)
    expect(parseBytes('1,5 GB')).toBe(1.5 * 1024 ** 3)
    expect(parseBytes('2 GiB')).toBe(2 * 1024 ** 3)
    expect(parseBytes('750k')).toBe(750 * 1024)
    expect(parseBytes('1048576')).toBe(1024 ** 2)
    expect(parseBytes('0')).toBe(0)
  })

  it('turns away anything else', () => {
    for (const text of [
      '',
      'lots',
      '-1 GB',
      '2 PB',
      '1.5',
      '1.000.000',
      'GB',
      '1 2 GB',
    ])
      expect(parseBytes(text), text).toBeNull()
  })
})

describe('formatBytes', () => {
  it('picks the unit a reader would', () => {
    expect(formatBytes(0, 'en')).toBe('0 B')
    expect(formatBytes(512, 'en')).toBe('512 B')
    expect(formatBytes(340 * 1024 ** 2, 'en')).toBe('340 MB')
    expect(formatBytes(1.25 * 1024 ** 3, 'en')).toBe('1.3 GB')
    expect(formatBytes(1.25 * 1024 ** 3, 'de')).toBe('1,3 GB')
  })
})

describe('exactBytes', () => {
  it('reads back as the same number of bytes', () => {
    for (const bytes of [
      0,
      1,
      1023,
      1024,
      1.5 * 1024 ** 3,
      2 * 1024 ** 3,
      123_456_789,
      5 * 1024 ** 4,
    ]) {
      for (const locale of ['en', 'de'])
        expect(parseBytes(exactBytes(bytes, locale)), `${bytes} in ${locale}`).toBe(bytes)
    }
    expect(exactBytes(2 * 1024 ** 3, 'en')).toBe('2 GB')
    expect(exactBytes(1.5 * 1024 ** 3, 'de')).toBe('1,5 GB')
  })
})
