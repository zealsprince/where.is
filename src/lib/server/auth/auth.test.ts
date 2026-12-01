import { eq } from 'drizzle-orm'
import { beforeEach, describe, expect, it } from 'vitest'
import { createDb } from '../db/client.ts'
import { runMigrations } from '../db/migrate.ts'
import { accessRequests, destinations, invites, loginTokens, sessions, subscriptions, trips, users } from '../db/schema.ts'
import { listGuests, removeGuest, renameGuest } from './guests.ts'
import { createInvite, getInvite, redeemInvite } from './invites.ts'
import { consumeLoginToken, issueLoginToken } from './login.ts'
import { ensureOwner } from './owner.ts'
import { approveRequest, denyRequest, forgetRequest, upsertAccessRequest } from './requests.ts'
import { createSession, deleteSession, getSessionUser } from './sessions.ts'
import { generateToken, hashToken } from './tokens.ts'

const past = () => new Date(Date.now() - 1000).toISOString()

let db: ReturnType<typeof createDb>
let owner: typeof users.$inferSelect

beforeEach(() => {
  db = createDb(':memory:')
  runMigrations(db)
  owner = ensureOwner(db, ' Owner@Example.com ')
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
  it('resolves the user for a fresh session', () => {
    const token = createSession(db, owner.id)
    expect(getSessionUser(db, token)?.id).toBe(owner.id)
    expect(getSessionUser(db, 'nope')).toBeNull()
  })

  it('rejects and removes an expired session', () => {
    const token = createSession(db, owner.id)
    db.update(sessions).set({
      expiresAt: past(),
    }).run()
    expect(getSessionUser(db, token)).toBeNull()
    expect(db.select().from(sessions).all()).toHaveLength(0)
  })

  it('deletes a session', () => {
    const token = createSession(db, owner.id)
    deleteSession(db, token)
    expect(getSessionUser(db, token)).toBeNull()
  })
})

describe('login tokens', () => {
  it('works once', () => {
    const token = issueLoginToken(db, 'owner@example.com')
    const user = consumeLoginToken(db, token)
    expect(user?.id).toBe(owner.id)
    expect(user?.lastLoginAt).not.toBeNull()
    expect(consumeLoginToken(db, token)).toBeNull()
  })

  it('returns null for an email that isn\'t a user', () => {
    const token = issueLoginToken(db, 'stranger@example.com')
    expect(consumeLoginToken(db, token)).toBeNull()
    expect(db.select().from(users).all()).toHaveLength(1)
  })

  it('returns null once expired', () => {
    const token = issueLoginToken(db, 'owner@example.com')
    db.update(loginTokens).set({
      expiresAt: past(),
    }).run()
    expect(consumeLoginToken(db, token)).toBeNull()
  })
})

describe('invites', () => {
  it('creates a guest, marks the invite used and only redeems once', () => {
    const token = createInvite(db, owner.id, 'Sam')
    expect(getInvite(db, token)?.note).toBe('Sam')

    const guest = redeemInvite(db, token, 'Sam@Example.com')
    expect(guest?.email).toBe('sam@example.com')
    expect(guest?.role).toBe('guest')

    const invite = db.select().from(invites).get()
    expect(invite?.usedBy).toBe(guest?.id)
    expect(invite?.usedAt).not.toBeNull()

    expect(getInvite(db, token)).toBeNull()
    expect(redeemInvite(db, token, 'other@example.com')).toBeNull()
  })

  it('reuses an existing user', () => {
    const token = createInvite(db, owner.id, null)
    expect(redeemInvite(db, token, 'owner@example.com')?.id).toBe(owner.id)
  })

  it('keeps the address I sent it to, lowercased', () => {
    const token = createInvite(db, owner.id, 'Sam', null, ' Sam@Example.com ')
    expect(getInvite(db, token)?.email).toBe('sam@example.com')

    expect(getInvite(db, createInvite(db, owner.id, null))?.email).toBeNull()
  })

  it('doesn\'t return an expired invite', () => {
    const token = createInvite(db, owner.id, null, past())
    expect(getInvite(db, token)).toBeNull()
    expect(redeemInvite(db, token, 'sam@example.com')).toBeNull()
  })
})

describe('access requests', () => {
  it('dedupes by email, and says which knock was the first', () => {
    expect(upsertAccessRequest(db, 'sam@example.com', 'hi')).toBe(true)
    expect(upsertAccessRequest(db, ' SAM@example.com', 'it\'s me again')).toBe(false)
    const all = db.select().from(accessRequests).all()
    expect(all).toHaveLength(1)
    expect(all[0].message).toBe('it\'s me again')
  })

  it('creates a guest on approval', () => {
    upsertAccessRequest(db, 'sam@example.com', null)
    const request = db.select().from(accessRequests).get()!
    const user = approveRequest(db, request.id)
    expect(user?.email).toBe('sam@example.com')
    expect(user?.role).toBe('guest')
    expect(db.select().from(accessRequests).where(eq(accessRequests.id, request.id)).get()?.status).toBe('approved')
  })
})

describe('answered requests', () => {
  const only = () => db.select().from(accessRequests).get()!

  it('keeps a no when they ask again', () => {
    upsertAccessRequest(db, 'sam@example.com', null)
    denyRequest(db, only().id)

    expect(upsertAccessRequest(db, 'sam@example.com', 'please')).toBe(false)
    expect(only()).toMatchObject({ status: 'denied', message: 'please' })
  })

  it('forgets one I\'ve answered, and never one that\'s waiting', () => {
    upsertAccessRequest(db, 'sam@example.com', null)
    expect(forgetRequest(db, only().id)).toBe(false)

    denyRequest(db, only().id)
    expect(forgetRequest(db, only().id)).toBe(true)
    expect(db.select().from(accessRequests).all()).toHaveLength(0)

    // Forgotten, so it's a first knock again
    expect(upsertAccessRequest(db, 'sam@example.com', null)).toBe(true)
  })
})

describe('guests', () => {
  function sam() {
    const token = createInvite(db, owner.id, 'Sam from Glasgow')
    return redeemInvite(db, token, 'sam@example.com')!
  }

  it('lists guests with what they follow, and leaves the owner out', () => {
    const guest = sam()
    const trip = db.insert(trips).values({ slug: 'porto', title: 'Porto', startDate: '2026-05-01' }).returning().get()
    const place = db.insert(destinations).values({ name: 'Svalbard' }).returning().get()
    db.insert(subscriptions).values([
      { userId: guest.id, tripId: trip.id },
      { userId: guest.id, destinationId: place.id },
    ]).run()

    expect(listGuests(db)).toMatchObject([
      {
        email: 'sam@example.com',
        inviteNote: 'Sam from Glasgow',
        followsEverything: false,
        trips: ['Porto'],
        places: ['Svalbard'],
      },
    ])

    db.insert(subscriptions).values({ userId: guest.id }).run()
    expect(listGuests(db)[0].followsEverything).toBe(true)
  })

  it('names a guest, clears the name again and never touches the owner', () => {
    const guest = sam()

    expect(renameGuest(db, guest.id, '  Sam  ')?.name).toBe('Sam')
    expect(renameGuest(db, guest.id, ' ')?.name).toBeNull()
    expect(renameGuest(db, owner.id, 'Me')).toBeUndefined()
  })

  it('removes a guest with their sessions, follows, request and unused links', () => {
    upsertAccessRequest(db, 'sam@example.com', 'let me in')
    const guest = sam()
    const session = createSession(db, guest.id)
    const link = issueLoginToken(db, guest.email)
    db.insert(subscriptions).values({ userId: guest.id }).run()

    expect(removeGuest(db, guest.id)).toMatchObject({ email: 'sam@example.com' })

    expect(getSessionUser(db, session)).toBeNull()
    expect(consumeLoginToken(db, link)).toBeNull()
    expect(db.select().from(subscriptions).all()).toEqual([])
    expect(db.select().from(accessRequests).all()).toEqual([])
    expect(db.select().from(loginTokens).all()).toEqual([])

    // The invite stays in the list without its guest
    expect(db.select().from(invites).get()).toMatchObject({ note: 'Sam from Glasgow', usedBy: null })
    expect(listGuests(db)).toEqual([])
  })

  it('refuses to remove the owner or someone who is not there', () => {
    expect(removeGuest(db, owner.id)).toBeUndefined()
    expect(removeGuest(db, 999)).toBeUndefined()
    expect(db.select().from(users).all()).toHaveLength(1)
  })
})
