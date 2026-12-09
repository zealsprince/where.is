import type { Db } from './db/client.ts'
import { beforeEach, describe, expect, it } from 'vitest'
import { destinations, users } from './db/schema.ts'
import { testDb } from './db/testing.ts'
import { isFollowingDestination } from './subscriptions.ts'
import { acceptSuggestion, declineSuggestion, listSuggestions, MAX_WAITING, suggest, suggestionsBy, waitingSuggestions, withdrawSuggestion } from './suggestions.ts'
import { ValidationError } from './trips.ts'

let db: Db
let sam: number
let kim: number

beforeEach(async () => {
  db = await testDb()
  sam = (await db.insert(users).values({ email: 'sam@example.com' }).returning())[0].id
  kim = (await db.insert(users).values({ email: 'kim@example.com' }).returning())[0].id
})

const place = async (name: string) => (await db.insert(destinations).values({ name }).returning())[0].id

describe('suggestions', () => {
  it('keeps a place with whether they would come along', async () => {
    await suggest(db, sam, { place: '  Kyoto  ', together: true })
    await suggest(db, sam, { place: 'Patagonia' })

    expect(await suggestionsBy(db, sam)).toMatchObject([
      { place: 'Kyoto', together: true, status: 'pending' },
      { place: 'Patagonia', together: false, status: 'pending' },
    ])
    expect(await suggestionsBy(db, kim)).toEqual([])
    expect(await waitingSuggestions(db)).toBe(2)
  })

  it('wants a place, and not an essay', async () => {
    await expect(suggest(db, sam, { place: '   ' })).rejects.toThrow(ValidationError)
    await expect(suggest(db, sam, {
      place: 'x'.repeat(81),
    })).rejects.toThrow(ValidationError)
    expect(await waitingSuggestions(db)).toBe(0)
  })

  it('stops one guest from piling them up, and no one else', async () => {
    for (let index = 0; index < MAX_WAITING; index++)
      await suggest(db, sam, { place: `Place ${index}` })

    await expect(suggest(db, sam, { place: 'One more' })).rejects.toThrow(ValidationError)
    await expect(suggest(db, kim, { place: 'Lisbon' })).resolves.toBeDefined()

    // An answer from me makes room again
    await declineSuggestion(db, (await suggestionsBy(db, sam))[0].id)
    await expect(suggest(db, sam, { place: 'One more' })).resolves.toBeDefined()
  })

  it('turns into a someday place its guest hears about', async () => {
    const { id } = await suggest(db, sam, { place: 'Kyoto' })
    const destinationId = await place('Kyoto')

    expect(await acceptSuggestion(db, id, destinationId)).toMatchObject({ status: 'accepted', destinationId })
    expect(await isFollowingDestination(db, sam, destinationId)).toBe(true)
    expect(await isFollowingDestination(db, kim, destinationId)).toBe(false)
    expect(await suggestionsBy(db, sam)).toMatchObject([
      { place: 'Kyoto', status: 'accepted', destinationId },
    ])
    expect(await listSuggestions(db)).toMatchObject([
      { place: 'Kyoto', email: 'sam@example.com', destinationName: 'Kyoto' },
    ])
    expect(await waitingSuggestions(db)).toBe(0)
  })

  it('answers once', async () => {
    const { id } = await suggest(db, sam, { place: 'Kyoto' })
    expect(await declineSuggestion(db, id)).toMatchObject({ status: 'declined' })

    expect(await acceptSuggestion(db, id, await place('Kyoto'))).toBeUndefined()
    expect(await declineSuggestion(db, id)).toBeUndefined()
  })

  it('drops out of sight when I let it pass', async () => {
    const { id } = await suggest(db, sam, { place: 'Kyoto' })
    await declineSuggestion(db, id)

    expect(await suggestionsBy(db, sam)).toEqual([])
    expect(await listSuggestions(db)).toMatchObject([
      { status: 'declined' },
    ])
  })

  it('lets a guest take back their own, while I haven\'t answered', async () => {
    const { id } = await suggest(db, sam, { place: 'Kyoto' })

    expect(await withdrawSuggestion(db, kim, id)).toBe(false)
    expect(await withdrawSuggestion(db, sam, id)).toBe(true)
    expect(await suggestionsBy(db, sam)).toEqual([])

    const answered = await suggest(db, sam, { place: 'Lisbon' })
    await acceptSuggestion(db, answered.id, await place('Lisbon'))
    expect(await withdrawSuggestion(db, sam, answered.id)).toBe(false)
  })
})
