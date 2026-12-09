import type { Db } from '../db/client.ts'
import { eq } from 'drizzle-orm'
import { beforeEach, describe, expect, it } from 'vitest'
import { accessRequests, destinations, invites, loginTokens, sessions, subscriptions, trips, users } from '../db/schema.ts'
import { testDb } from '../db/testing.ts'
import { listGuests, removeGuest, renameGuest } from './guests.ts'
import { createInvite, getInvite, redeemInvite } from './invites.ts'
import { consumeLoginToken, issueLoginToken } from './login.ts'
import { ensureOwner } from './owner.ts'
import { approveRequest, denyRequest, forgetRequest, upsertAccessRequest } from './requests.ts'
import { createSession, deleteSession, getSessionUser } from './sessions.ts'
import { generateToken, hashToken } from './tokens.ts'

const past = () => new Date(Date.now() - 1000).toISOString()

let db: Db
let owner: typeof users.$inferSelect

beforeEach(async () => {
  db = await testDb()
  owner = await ensureOwner(db, ' Owner@Example.com ')
})

describe('tokens', () => {
  it('generates distinct base64url tokens', () => {
    const a = generateToken()
    const b = generateToken()
    expect(a).not.toBe(b)
    expect(a).toMatch(/^[\w-]{43}$/)
  })

  it('hashes stably to sha256 hex', () => {
    expect(hashToken('abc')).toBe(hashToken('abc'))
    expect(hashToken('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad')
  })
})

describe('owner', () => {
  it('stores the owner lowercased and trimmed', () => {
    expect(owner.email).toBe('owner@example.com')
    expect(owner.role).toBe('owner')
  })
})

describe('sessions', () => {
  it('resolves the user for a fresh session', async () => {
    const token = await createSession(db, owner.id)
    expect((await getSessionUser(db, token))?.id).toBe(owner.id)
    expect(await getSessionUser(db, 'nope')).toBeNull()
  })

  it('rejects and removes an expired session', async () => {
    const token = await createSession(db, owner.id)
    await db.update(sessions).set({
      expiresAt: past(),
    })
    expect(await getSessionUser(db, token)).toBeNull()
    expect(await db.select().from(sessions)).toHaveLength(0)
  })

  it('deletes a session', async () => {
    const token = await createSession(db, owner.id)
    await deleteSession(db, token)
    expect(await getSessionUser(db, token)).toBeNull()
  })
})

describe('login tokens', () => {
  it('works once', async () => {
    const token = await issueLoginToken(db, 'owner@example.com')
    const user = await consumeLoginToken(db, token)
    expect(user?.id).toBe(owner.id)
    expect(user?.lastLoginAt).not.toBeNull()
    expect(await consumeLoginToken(db, token)).toBeNull()
  })

  it('returns null for an email that isn\'t a user', async () => {
    const token = await issueLoginToken(db, 'stranger@example.com')
    expect(await consumeLoginToken(db, token)).toBeNull()
    expect(await db.select().from(users)).toHaveLength(1)
  })

  it('returns null once expired', async () => {
    const token = await issueLoginToken(db, 'owner@example.com')
    await db.update(loginTokens).set({
      expiresAt: past(),
    })
    expect(await consumeLoginToken(db, token)).toBeNull()
  })
})

describe('invites', () => {
  it('creates a guest, marks the invite used and only redeems once', async () => {
    const token = await createInvite(db, owner.id, 'Sam')
    expect((await getInvite(db, token))?.note).toBe('Sam')

    const guest = await redeemInvite(db, token, 'Sam@Example.com')
    expect(guest?.email).toBe('sam@example.com')
    expect(guest?.role).toBe('guest')

    const [invite] = await db.select().from(invites)
    expect(invite?.usedBy).toBe(guest?.id)
    expect(invite?.usedAt).not.toBeNull()

    expect(await getInvite(db, token)).toBeNull()
    expect(await redeemInvite(db, token, 'other@example.com')).toBeNull()
  })

  it('reuses an existing user', async () => {
    const token = await createInvite(db, owner.id, null)
    expect((await redeemInvite(db, token, 'owner@example.com'))?.id).toBe(owner.id)
  })

  it('keeps the address I sent it to, lowercased', async () => {
    const token = await createInvite(db, owner.id, 'Sam', null, ' Sam@Example.com ')
    expect((await getInvite(db, token))?.email).toBe('sam@example.com')

    expect((await getInvite(db, await createInvite(db, owner.id, null)))?.email).toBeNull()
  })

  it('doesn\'t return an expired invite', async () => {
    const token = await createInvite(db, owner.id, null, past())
    expect(await getInvite(db, token)).toBeNull()
    expect(await redeemInvite(db, token, 'sam@example.com')).toBeNull()
  })
})

describe('access requests', () => {
  it('dedupes by email, and says which knock was the first', async () => {
    expect(await upsertAccessRequest(db, owner.id, 'sam@example.com', 'hi')).toBe(true)
    expect(await upsertAccessRequest(db, owner.id, ' SAM@example.com', 'it\'s me again')).toBe(false)
    const all = await db.select().from(accessRequests)
    expect(all).toHaveLength(1)
    expect(all[0].message).toBe('it\'s me again')
  })

  it('creates a guest on approval', async () => {
    await upsertAccessRequest(db, owner.id, 'sam@example.com', null)
    const request = (await db.select().from(accessRequests))[0]!
    const user = await approveRequest(db, owner, request.id)
    expect(user?.email).toBe('sam@example.com')
    expect(user?.role).toBe('guest')
    expect((await db.select().from(accessRequests).where(eq(accessRequests.id, request.id)))[0]?.status).toBe('approved')
  })
})

describe('answered requests', () => {
  const only = async () => (await db.select().from(accessRequests))[0]!

  it('keeps a no when they ask again', async () => {
    await upsertAccessRequest(db, owner.id, 'sam@example.com', null)
    await denyRequest(db, owner, (await only()).id)

    expect(await upsertAccessRequest(db, owner.id, 'sam@example.com', 'please')).toBe(false)
    expect(await only()).toMatchObject({ status: 'denied', message: 'please' })
  })

  it('forgets one I\'ve answered, and never one that\'s waiting', async () => {
    await upsertAccessRequest(db, owner.id, 'sam@example.com', null)
    expect(await forgetRequest(db, owner, (await only()).id)).toBe(false)

    await denyRequest(db, owner, (await only()).id)
    expect(await forgetRequest(db, owner, (await only()).id)).toBe(true)
    expect(await db.select().from(accessRequests)).toHaveLength(0)

    // Forgotten, so it's a first knock again
    expect(await upsertAccessRequest(db, owner.id, 'sam@example.com', null)).toBe(true)
  })
})

describe('guests', () => {
  async function sam() {
    const token = await createInvite(db, owner.id, 'Sam from Glasgow')
    return (await redeemInvite(db, token, 'sam@example.com'))!
  }

  it('lists guests with what they follow, and leaves the owner out', async () => {
    const guest = await sam()
    const [trip] = await db.insert(trips).values({
      ownerId: owner.id,
      slug: 'porto',
      title: 'Porto',
      startDate: '2026-05-01',
    }).returning()
    const [place] = await db.insert(destinations).values({ ownerId: owner.id, name: 'Svalbard' }).returning()
    await db.insert(subscriptions).values([
      { userId: guest.id, tripId: trip.id },
      { userId: guest.id, destinationId: place.id },
    ])

    expect(await listGuests(db, owner)).toMatchObject([
      {
        email: 'sam@example.com',
        inviteNote: 'Sam from Glasgow',
        followsEverything: false,
        trips: ['Porto'],
        places: ['Svalbard'],
      },
    ])

    await db.insert(subscriptions).values({ userId: guest.id, spaceId: owner.id })
    expect((await listGuests(db, owner))[0].followsEverything).toBe(true)
  })

  it('names a guest, clears the name again and never touches the owner', async () => {
    const guest = await sam()

    expect((await renameGuest(db, owner, guest.id, '  Sam  '))?.name).toBe('Sam')
    expect((await renameGuest(db, owner, guest.id, ' '))?.name).toBeNull()
    expect(await renameGuest(db, owner, owner.id, 'Me')).toBeUndefined()
  })

  it('removes a guest with their sessions, follows, request and unused links', async () => {
    await upsertAccessRequest(db, owner.id, 'sam@example.com', 'let me in')
    const guest = await sam()
    const session = await createSession(db, guest.id)
    const link = await issueLoginToken(db, guest.email)
    await db.insert(subscriptions).values({ userId: guest.id, spaceId: owner.id })

    expect(await removeGuest(db, owner, guest.id)).toMatchObject({ email: 'sam@example.com' })

    expect(await getSessionUser(db, session)).toBeNull()
    expect(await consumeLoginToken(db, link)).toBeNull()
    expect(await db.select().from(subscriptions)).toEqual([])
    expect(await db.select().from(accessRequests)).toEqual([])
    expect(await db.select().from(loginTokens)).toEqual([])

    // The invite stays in the list without its guest
    expect((await db.select().from(invites))[0]).toMatchObject({ note: 'Sam from Glasgow', usedBy: null })
    expect(await listGuests(db, owner)).toEqual([])
  })

  it('refuses to remove the owner or someone who is not there', async () => {
    expect(await removeGuest(db, owner, owner.id)).toBeUndefined()
    expect(await removeGuest(db, owner, 999)).toBeUndefined()
    expect(await db.select().from(users)).toHaveLength(1)
  })
})
