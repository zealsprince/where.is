import type { Db } from './db/client.ts'
import type { Trip } from './db/schema.ts'
import { beforeAll, describe, expect, it } from 'vitest'
import { trips } from './db/schema.ts'
import { testDb, testOwner } from './db/testing.ts'
import { slugify, uniqueSlug } from './slug.ts'

describe('slugify', () => {
  it('spells out German letters and strips other diacritics', () => {
    expect(slugify('Weekend in Zürich')).toBe('weekend-in-zuerich')
    expect(slugify('Straße nach Köln')).toBe('strasse-nach-koeln')
    expect(slugify('Café à São Paulo')).toBe('cafe-a-sao-paulo')
  })

  it('collapses punctuation and trims dashes', () => {
    expect(slugify('  --Hello, World!--  ')).toBe('hello-world')
    expect(slugify('日本')).toBe('')
  })

  it('caps at 64 characters without a trailing dash', () => {
    const slug = slugify(`${'a'.repeat(63)} b`)
    expect(slug).toBe('a'.repeat(63))
    expect(slugify('x'.repeat(100))).toHaveLength(64)
  })
})

describe('uniqueSlug', () => {
  let db: Db
  let first: Trip
  let ownerId: number

  beforeAll(async () => {
    db = await testDb()
    ownerId = (await testOwner(db)).id
    ;[first] = await db.insert(trips).values([
      {
        ownerId,
        slug: 'lisbon',
        title: 'Lisbon',
        startDate: '2026-01-01',
      },
      {
        ownerId,
        slug: 'lisbon-2',
        title: 'Lisbon again',
        startDate: '2026-02-01',
      },
    ]).returning()
  })

  it('appends the next free number', async () => {
    expect(await uniqueSlug(db, ownerId, 'porto')).toBe('porto')
    expect(await uniqueSlug(db, ownerId, 'lisbon')).toBe('lisbon-3')
  })

  it('ignores the excluded trip', async () => {
    expect(await uniqueSlug(db, ownerId, 'lisbon', first.id)).toBe('lisbon')
  })

  it('keeps suffixed slugs within 64 characters', async () => {
    const long = 'y'.repeat(64)
    await db.insert(trips).values({
      ownerId,
      slug: long,
      title: 'Long',
      startDate: '2026-03-01',
    })
    expect(await uniqueSlug(db, ownerId, long)).toBe(`${'y'.repeat(62)}-2`)
  })

  it('only counts the same owner\'s trips', async () => {
    const other = (await testOwner(db, 'other@example.com')).id

    expect(await uniqueSlug(db, other, 'lisbon')).toBe('lisbon')
  })
})
