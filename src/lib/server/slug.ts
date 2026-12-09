import type { Db } from './db/client.ts'
import { and, eq, ne } from 'drizzle-orm'
import { trips } from './db/schema.ts'

const MAX_LENGTH = 64

const GERMAN: Record<string, string> = { ä: 'ae', ö: 'oe', ü: 'ue', ß: 'ss' }

export function slugify(title: string) {
  return title
    .toLowerCase()
    .replace(/[äöüß]/g, char => GERMAN[char])
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, MAX_LENGTH)
    .replace(/-+$/, '')
}

// A slug is unique among one owner's trips, so only theirs are asked. Another space having it tells nobody anything
export async function uniqueSlug(db: Pick<Db, 'select'>, ownerId: number, base: string, excludeTripId?: number) {
  const taken = async (slug: string) => Boolean((await db.select({ id: trips.id })
    .from(trips)
    .where(and(
      eq(trips.ownerId, ownerId),
      eq(trips.slug, slug),
      excludeTripId === undefined
        ? undefined
        : ne(trips.id, excludeTripId),
    )))[0])

  let slug = base
  for (let n = 2; await taken(slug); n++) {
    const suffix = `-${n}`
    slug = `${base.slice(0, MAX_LENGTH - suffix.length).replace(/-+$/, '')}${suffix}`
  }
  return slug
}
