import type { Db } from './db/client.ts'
import type { User } from './db/schema.ts'
import { beforeEach, describe, expect, it } from 'vitest'
import { destinations, users } from './db/schema.ts'
import { testDb, testOwner } from './db/testing.ts'
import { isFollowingDestination } from './subscriptions.ts'
import { acceptSuggestion, declineSuggestion, listSuggestions, MAX_WAITING, suggest, suggestionsBy, waitingSuggestions, withdrawSuggestion } from './suggestions.ts'
import { ValidationError } from './trips.ts'

let db: Db
let owner: User
let sam: number
let kim: number

beforeEach(async () => {
  db = await testDb()
  owner = await testOwner(db)
  sam = (await db.insert(users).values({ email: 'sam@example.com' }).returning())[0].id
  kim = (await db.insert(users).values({ email: 'kim@example.com' }).returning())[0].id
})

const place = async (name: string) => (await db.insert(destinations).values({ name, ownerId: owner.id }).returning())[0].id

describe('suggestions', () => {
  it('keeps a place with whether they would come along', async () => {
    await suggest(db, sam, owner.id, { place: '  Kyoto  ', together: true })
    await suggest(db, sam, owner.id, { place: 'Patagonia' })

    expect(await suggestionsBy(db, sam, owner.id)).toMatchObject([
      { place: 'Kyoto', together: true, status: 'pending' },
      { place: 'Patagonia', together: false, status: 'pending' },
    ])
    expect(await suggestionsBy(db, kim, owner.id)).toEqual([])
    expect(await waitingSuggestions(db, owner)).toBe(2)
  })

  it('wants a place, and not an essay', async () => {
    await expect(suggest(db, sam, owner.id, { place: '   ' })).rejects.toThrow(ValidationError)
    await expect(suggest(db, sam, owner.id, {
      place: 'x'.repeat(81),
    })).rejects.toThrow(ValidationError)
    expect(await waitingSuggestions(db, owner)).toBe(0)
  })

  it('stops one guest from piling them up, and no one else', async () => {
    for (let index = 0; index < MAX_WAITING; index++)
      await suggest(db, sam, owner.id, { place: `Place ${index}` })

    await expect(suggest(db, sam, owner.id, { place: 'One more' })).rejects.toThrow(ValidationError)
    await expect(suggest(db, kim, owner.id, { place: 'Lisbon' })).resolves.toBeDefined()

    // An answer from me makes room again
    await declineSuggestion(db, owner, (await suggestionsBy(db, sam, owner.id))[0].id)
    await expect(suggest(db, sam, owner.id, { place: 'One more' })).resolves.toBeDefined()
  })

  it('turns into a someday place its guest hears about', async () => {
    const { id } = await suggest(db, sam, owner.id, { place: 'Kyoto' })
    const destinationId = await place('Kyoto')

    expect(await acceptSuggestion(db, owner, id, destinationId)).toMatchObject({ status: 'accepted', destinationId })
    expect(await isFollowingDestination(db, sam, destinationId)).toBe(true)
    expect(await isFollowingDestination(db, kim, destinationId)).toBe(false)
    expect(await suggestionsBy(db, sam, owner.id)).toMatchObject([
      { place: 'Kyoto', status: 'accepted', destinationId },
    ])
    expect(await listSuggestions(db, owner)).toMatchObject([
      { place: 'Kyoto', email: 'sam@example.com', destinationName: 'Kyoto' },
    ])
    expect(await waitingSuggestions(db, owner)).toBe(0)
  })

  it('answers once', async () => {
    const { id } = await suggest(db, sam, owner.id, { place: 'Kyoto' })
    expect(await declineSuggestion(db, owner, id)).toMatchObject({ status: 'declined' })

    expect(await acceptSuggestion(db, owner, id, await place('Kyoto'))).toBeUndefined()
    expect(await declineSuggestion(db, owner, id)).toBeUndefined()
  })

  it('drops out of sight when I let it pass', async () => {
    const { id } = await suggest(db, sam, owner.id, { place: 'Kyoto' })
    await declineSuggestion(db, owner, id)

    expect(await suggestionsBy(db, sam, owner.id)).toEqual([])
    expect(await listSuggestions(db, owner)).toMatchObject([
      { status: 'declined' },
    ])
  })

  it('lets a guest take back their own, while I haven\'t answered', async () => {
    const { id } = await suggest(db, sam, owner.id, { place: 'Kyoto' })

    expect(await withdrawSuggestion(db, kim, id)).toBe(false)
    expect(await withdrawSuggestion(db, sam, id)).toBe(true)
    expect(await suggestionsBy(db, sam, owner.id)).toEqual([])

    const answered = await suggest(db, sam, owner.id, { place: 'Lisbon' })
    await acceptSuggestion(db, owner, answered.id, await place('Lisbon'))
    expect(await withdrawSuggestion(db, sam, answered.id)).toBe(false)
  })
})
