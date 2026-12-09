import type { Db } from './db/client.ts'
import type { Field } from './trips.ts'
import { and, asc, count, desc, eq, ne } from 'drizzle-orm'
import { destinations, suggestions, users } from './db/schema.ts'
import { followDestination } from './subscriptions.ts'
import { required, ValidationError } from './trips.ts'

// A guest is someone I let in, but the form is still an open door into my inbox. This is how many places one of
// them can have waiting on me at a time
export const MAX_WAITING = 8

const MAX_LENGTH = 80

export interface SuggestionInput {
  place: Field
  together?: boolean
}

export async function suggest(db: Db, userId: number, input: SuggestionInput) {
  const place = required(input.place, 'errors.placeRequired')
  if (place.length > MAX_LENGTH)
    throw new ValidationError('errors.suggestionTooLong')

  return db.transaction(async (tx) => {
    const waiting = (await tx.select({
      total: count(),
    })
      .from(suggestions)
      .where(and(eq(suggestions.userId, userId), eq(suggestions.status, 'pending'))))[0]
      ?.total ?? 0
    if (waiting >= MAX_WAITING)
      throw new ValidationError('errors.tooManySuggestions')

    const [row] = await tx.insert(suggestions).values({
      userId,
      place,
      together: Boolean(input.together),
    }).returning()
    return row
  })
}

// What a guest has put forward, for their own eyes. One I let pass drops out without a word
export async function suggestionsBy(db: Db, userId: number) {
  return db.select({
    id: suggestions.id,
    place: suggestions.place,
    together: suggestions.together,
    status: suggestions.status,
    destinationId: suggestions.destinationId,
  })
    .from(suggestions)
    .where(and(eq(suggestions.userId, userId), ne(suggestions.status, 'declined')))
    .orderBy(asc(suggestions.createdAt), asc(suggestions.id))
}

// Only their own, and only while I haven't answered
export async function withdrawSuggestion(db: Db, userId: number, id: number) {
  return (await db.delete(suggestions)
    .where(and(eq(suggestions.id, id), eq(suggestions.userId, userId), eq(suggestions.status, 'pending')))
    .returning({ id: suggestions.id }))
    .length > 0
}

export async function listSuggestions(db: Db) {
  return db.select({
    id: suggestions.id,
    place: suggestions.place,
    together: suggestions.together,
    status: suggestions.status,
    createdAt: suggestions.createdAt,
    email: users.email,
    name: users.name,
    destinationId: suggestions.destinationId,
    destinationName: destinations.name,
  })
    .from(suggestions)
    .innerJoin(users, eq(users.id, suggestions.userId))
    .leftJoin(destinations, eq(destinations.id, suggestions.destinationId))
    .orderBy(desc(suggestions.createdAt), desc(suggestions.id))
}

export async function waitingSuggestions(db: Db) {
  return (await db.select({
    total: count(),
  }).from(suggestions).where(eq(suggestions.status, 'pending')))[0]?.total ?? 0
}

export async function findSuggestion(db: Db, id: number) {
  return (await db.select().from(suggestions).where(eq(suggestions.id, id)))[0]
}

async function decide(db: Pick<Db, 'update'>, id: number, values: { status: 'accepted' | 'declined', destinationId?: number }) {
  const [row] = await db.update(suggestions)
    .set({
      ...values,
      decidedAt: new Date().toISOString(),
    })
    .where(and(eq(suggestions.id, id), eq(suggestions.status, 'pending')))
    .returning()
  return row
}

// It's a Someday place now. Whoever asked for it hears when it gets planned, the same as if they'd pressed the
// button on it themselves
export async function acceptSuggestion(db: Db, id: number, destinationId: number) {
  return db.transaction(async (tx) => {
    const accepted = await decide(tx, id, { status: 'accepted', destinationId })
    if (accepted)
      await followDestination(tx, accepted.userId, destinationId)

    return accepted
  })
}

export async function declineSuggestion(db: Db, id: number) {
  return decide(db, id, { status: 'declined' })
}
