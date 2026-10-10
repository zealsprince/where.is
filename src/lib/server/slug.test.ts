import { describe, expect, it } from 'vitest'
import { createDb } from './db/client.ts'
import { runMigrations } from './db/migrate.ts'
import { trips } from './db/schema.ts'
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
  const db = createDb(':memory:')
  runMigrations(db)
  const [first] = db.insert(trips).values([
    { slug: 'lisbon', title: 'Lisbon', startDate: '2026-01-01' },
    { slug: 'lisbon-2', title: 'Lisbon again', startDate: '2026-02-01' },
  ]).returning().all()

  it('appends the next free number', () => {
    expect(uniqueSlug(db, 'porto')).toBe('porto')
    expect(uniqueSlug(db, 'lisbon')).toBe('lisbon-3')
  })

  it('ignores the excluded trip', () => {
    expect(uniqueSlug(db, 'lisbon', first.id)).toBe('lisbon')
  })

  it('keeps suffixed slugs within 64 characters', () => {
    const long = 'y'.repeat(64)
    db.insert(trips).values({ slug: long, title: 'Long', startDate: '2026-03-01' }).run()
    expect(uniqueSlug(db, long)).toBe(`${'y'.repeat(62)}-2`)
  })
})
