import { describe, expect, it } from 'vitest'
import { createDb } from './db/client.ts'
import { runMigrations } from './db/migrate.ts'
import { trips } from './db/schema.ts'
import { seed } from './db/seed.ts'
import { tripVisibleTo, visibleVisibilities } from './visibility.ts'

describe('visibility', () => {
  const db = createDb(':memory:')
  runMigrations(db)
  seed(db)
  db.insert(trips).values([
    {
      slug: 'for-guests',
      title: 'Guests',
      startDate: '2026-06-01',
      visibility: 'guests',
    },
    {
      slug: 'just-me',
      title: 'Private',
      startDate: '2026-07-01',
      visibility: 'private',
    },
  ]).run()

  const slugs = (role: 'owner' | 'guest' | null) =>
    db.select({ slug: trips.slug })
      .from(trips)
      .where(tripVisibleTo(role
        ? { role }
        : null))
      .orderBy(trips.slug)
      .all()
      .map(trip => trip.slug)

  it('shows anonymous viewers only public trips', () => {
    expect(visibleVisibilities(null)).toEqual(['public'])
    expect(slugs(null)).toEqual(['portugal-2026'])
  })

  it('shows guests public and guest trips', () => {
    expect(slugs('guest')).toEqual(['for-guests', 'portugal-2026'])
  })

  it('shows the owner everything', () => {
    expect(slugs('owner')).toEqual(['for-guests', 'just-me', 'portugal-2026'])
  })
})
