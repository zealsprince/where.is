import { beforeEach, describe, expect, it } from 'vitest'
import { createDb } from './db/client.ts'
import { runMigrations } from './db/migrate.ts'
import { destinations, users } from './db/schema.ts'
import { isFollowingDestination } from './subscriptions.ts'
import { acceptSuggestion, declineSuggestion, listSuggestions, MAX_WAITING, suggest, suggestionsBy, waitingSuggestions, withdrawSuggestion } from './suggestions.ts'
import { ValidationError } from './trips.ts'

let db: ReturnType<typeof createDb>
let sam: number
let kim: number

beforeEach(() => {
  db = createDb(':memory:')
  runMigrations(db)
  sam = db.insert(users).values({ email: 'sam@example.com' }).returning().get().id
  kim = db.insert(users).values({ email: 'kim@example.com' }).returning().get().id
})

const place = (name: string) => db.insert(destinations).values({ name }).returning().get().id

describe('suggestions', () => {
  it('keeps a place with whether they would come along', () => {
    suggest(db, sam, { place: '  Kyoto  ', together: true })
    suggest(db, sam, { place: 'Patagonia' })

    expect(suggestionsBy(db, sam)).toMatchObject([
      { place: 'Kyoto', together: true, status: 'pending' },
      { place: 'Patagonia', together: false, status: 'pending' },
    ])
    expect(suggestionsBy(db, kim)).toEqual([])
    expect(waitingSuggestions(db)).toBe(2)
  })

  it('wants a place, and not an essay', () => {
    expect(() => suggest(db, sam, { place: '   ' })).toThrow(ValidationError)
    expect(() => suggest(db, sam, {
      place: 'x'.repeat(81),
    })).toThrow(ValidationError)
    expect(waitingSuggestions(db)).toBe(0)
  })

  it('stops one guest from piling them up, and no one else', () => {
    for (let index = 0; index < MAX_WAITING; index++)
      suggest(db, sam, { place: `Place ${index}` })

    expect(() => suggest(db, sam, { place: 'One more' })).toThrow(ValidationError)
    expect(() => suggest(db, kim, { place: 'Lisbon' })).not.toThrow()

    // An answer from me makes room again
    declineSuggestion(db, suggestionsBy(db, sam)[0].id)
    expect(() => suggest(db, sam, { place: 'One more' })).not.toThrow()
  })

  it('turns into a someday place its guest hears about', () => {
    const { id } = suggest(db, sam, { place: 'Kyoto' })
    const destinationId = place('Kyoto')

    expect(acceptSuggestion(db, id, destinationId)).toMatchObject({ status: 'accepted', destinationId })
    expect(isFollowingDestination(db, sam, destinationId)).toBe(true)
    expect(isFollowingDestination(db, kim, destinationId)).toBe(false)
    expect(suggestionsBy(db, sam)).toMatchObject([
      { place: 'Kyoto', status: 'accepted', destinationId },
    ])
    expect(listSuggestions(db)).toMatchObject([
      { place: 'Kyoto', email: 'sam@example.com', destinationName: 'Kyoto' },
    ])
    expect(waitingSuggestions(db)).toBe(0)
  })

  it('answers once', () => {
    const { id } = suggest(db, sam, { place: 'Kyoto' })
    expect(declineSuggestion(db, id)).toMatchObject({ status: 'declined' })

    expect(acceptSuggestion(db, id, place('Kyoto'))).toBeUndefined()
    expect(declineSuggestion(db, id)).toBeUndefined()
  })

  it('drops out of sight when I let it pass', () => {
    const { id } = suggest(db, sam, { place: 'Kyoto' })
    declineSuggestion(db, id)

    expect(suggestionsBy(db, sam)).toEqual([])
    expect(listSuggestions(db)).toMatchObject([
      { status: 'declined' },
    ])
  })

  it('lets a guest take back their own, while I haven\'t answered', () => {
    const { id } = suggest(db, sam, { place: 'Kyoto' })

    expect(withdrawSuggestion(db, kim, id)).toBe(false)
    expect(withdrawSuggestion(db, sam, id)).toBe(true)
    expect(suggestionsBy(db, sam)).toEqual([])

    const answered = suggest(db, sam, { place: 'Lisbon' })
    acceptSuggestion(db, answered.id, place('Lisbon'))
    expect(withdrawSuggestion(db, sam, answered.id)).toBe(false)
  })
})
