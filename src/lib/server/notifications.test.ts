import type { Db } from './db/client.ts'
import type { Email } from './email.ts'
import type { Send } from './notifications.ts'
import { eq } from 'drizzle-orm'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { guests, notifications, trips, users } from './db/schema.ts'
import { testDb, testOwner } from './db/testing.ts'
import { DEBOUNCE_MS, enqueue, MAX_ATTEMPTS, notifyTripPublished, processOutbox, recipientsFor } from './notifications.ts'
import { follow, followEverything } from './subscriptions.ts'
import { addJournalEntry } from './trips.ts'

// Postcards are switched off on the site. These tests keep them working for when they're back
vi.mock('#lib/postcards.ts', () => ({ POSTCARDS: true }))
vi.mock('$app/env/private', () => ({ ORIGIN: 'https://where.example', RESEND_API_KEY: undefined, EMAIL_FROM: 'test@example.com' }))

let db: Db
let owner: typeof users.$inferSelect

// Everyone signed in here is one of the owner's guests, as everyone but the owner always was
async function user(email: string, values: Partial<typeof users.$inferInsert> = {}) {
  const [row] = await db.insert(users).values({ email, ...values }).returning()
  await db.insert(guests).values({ ownerId: owner.id, guestId: row.id })
  return row
}

async function trip(slug: string, visibility: 'public' | 'guests' | 'private' = 'guests') {
  return (await db.insert(trips).values({
    ownerId: owner.id,
    slug,
    title: `Trip ${slug}`,
    startDate: '2026-05-01',
    visibility,
  }).returning())[0]
}

function recorder(error: { message: string } | null = null) {
  const sent: Email[] = []
  const send: Send = async (email) => {
    sent.push(email)
    return { error }
  }
  return { sent, send }
}

const later = (ms: number) => new Date(Date.now() + ms)
const outbox = async () => await db.select().from(notifications)

beforeEach(async () => {
  db = await testDb()
  owner = await testOwner(db)
})

describe('recipientsFor', () => {
  it('picks followers who can see the trip and leaves the owner out', async () => {
    const portugal = await trip('portugal')
    const other = await trip('other')
    const hidden = await trip('hidden', 'private')
    const follower = await user('follower@example.com')
    const everything = await user('everything@example.com')
    const elsewhere = await user('elsewhere@example.com')

    await follow(db, follower.id, portugal.id)
    await followEverything(db, everything.id, owner.id)
    await follow(db, everything.id, portugal.id)
    await followEverything(db, owner.id, owner.id)
    await follow(db, owner.id, portugal.id)
    await follow(db, elsewhere.id, other.id)

    expect((await recipientsFor(db, portugal.id)).map(row => row.email)).toEqual(['follower@example.com', 'everything@example.com'])
    expect(await recipientsFor(db, hidden.id)).toEqual([])
  })
})

describe('enqueue', () => {
  it('merges photos into an unsent row', async () => {
    const portugal = await trip('portugal')
    const guest = await user('guest@example.com')
    await follow(db, guest.id, portugal.id)

    await enqueue(db, { kind: 'photos', tripId: portugal.id, count: 2 })
    await enqueue(db, { kind: 'photos', tripId: portugal.id, count: 3 })
    expect((await outbox()).map(row => [row.kind, row.count])).toEqual([
      ['photos', 5],
    ])

    await db.update(notifications).set({
      sentAt: new Date().toISOString(),
    })
    await enqueue(db, { kind: 'photos', tripId: portugal.id })
    expect((await outbox()).map(row => row.count)).toEqual([5, 1])
  })

  it('skips private trips when publishing', async () => {
    const hidden = await trip('hidden', 'private')
    await user('guest@example.com')
    expect(await notifyTripPublished(db, hidden)).toBe(0)
    expect(await outbox()).toEqual([])
  })
})

describe('processOutbox', () => {
  let portugal: Awaited<ReturnType<typeof trip>>

  beforeEach(async () => {
    portugal = await trip('portugal')
    await follow(db, (await user('en@example.com')).id, portugal.id)
  })

  async function addEntry(title?: string) {
    const entry = (await addJournalEntry(db, owner, portugal.id, { date: '2026-05-09', title, body: 'Text' }))!
    await enqueue(db, { kind: 'journal', tripId: portugal.id, refId: entry.id })
  }

  it('waits for the debounce, then sends one email per user with everything in it', async () => {
    await addEntry('Porto at night')
    await enqueue(db, { kind: 'photos', tripId: portugal.id, count: 3 })
    const { sent, send } = recorder()

    expect(await processOutbox(db, send)).toEqual({ sent: 0, failed: 0 })
    expect(sent).toEqual([])

    expect(await processOutbox(db, send, {
      now: later(DEBOUNCE_MS + 1000),
    })).toEqual({ sent: 1, failed: 0 })
    expect(sent).toHaveLength(1)
    expect(sent[0].to).toBe('en@example.com')
    expect(sent[0].subject).toBe('News from the road')
    expect(sent[0].text).toContain('Trip portugal\n- New journal entry: Porto at night\n- 3 new photos\nhttps://where.example/trips/portugal')
    expect(sent[0].text).toContain('https://where.example/me')

    // The same news as a postcard, with a way out that needs no sign-in
    const token = (await db.select().from(users).where(eq(users.email, 'en@example.com')))[0]!.unsubscribeToken
    expect(token).toMatch(/^[\w-]{43}$/)
    expect(sent[0].text).toContain(`Stop all postcards: https://where.example/unsubscribe/${token}`)
    expect(sent[0].html).toContain('Porto at night')
    expect(sent[0].html).toContain(`href="https://where.example/unsubscribe/${token}"`)
    expect(sent[0].headers).toEqual({ 'List-Unsubscribe': `<https://where.example/unsubscribe/${token}>` })
    expect((await outbox()).every(row => row.sentAt)).toBe(true)

    expect(await processOutbox(db, send, {
      now: later(DEBOUNCE_MS * 2),
    })).toEqual({ sent: 0, failed: 0 })
  })

  it('writes in the user\'s language', async () => {
    await db.update(users).set({ locale: 'de' })
    await addEntry()
    const { sent, send } = recorder()
    await processOutbox(db, send, { force: true })
    expect(sent[0].subject).toBe('Neues von unterwegs')
    expect(sent[0].text).toContain('- Neuer Tagebucheintrag: 09.05.2026')
  })

  it('sends right away when forced', async () => {
    await addEntry()
    const { sent, send } = recorder()
    expect(await processOutbox(db, send, { force: true })).toEqual({ sent: 1, failed: 0 })
    expect(sent).toHaveLength(1)
  })

  it('backs off after a failure and gives up after six', async () => {
    await addEntry()
    const { sent, send } = recorder({ message: 'nope' })
    let now = new Date()

    expect(await processOutbox(db, send, { now, force: true })).toEqual({ sent: 0, failed: 1 })
    let [row] = await outbox()
    expect(row.attempts).toBe(1)
    expect(row.lastError).toBe('nope')
    expect(row.nextAttemptAt).toBe(new Date(now.getTime() + 2 * 60_000).toISOString())

    expect(await processOutbox(db, send, { now, force: true })).toEqual({ sent: 0, failed: 0 })

    for (let attempt = 2; attempt <= MAX_ATTEMPTS; attempt++) {
      now = new Date((await outbox())[0].nextAttemptAt!)
      await processOutbox(db, send, { now, force: true })
    }
    ;[row] = await outbox()
    expect(sent).toHaveLength(MAX_ATTEMPTS)
    expect(row.attempts).toBe(MAX_ATTEMPTS)
    expect(row.sentAt).toBeNull()
    expect(row.nextAttemptAt).toBeNull()
    expect(row.lastError).toBe('gave up: nope')

    expect(await processOutbox(db, send, {
      now: later(DEBOUNCE_MS * 100),
      force: true,
    })).toEqual({ sent: 0, failed: 0 })
  })

  it('doesn\'t throw when the sender does', async () => {
    await addEntry()
    const send: Send = async () => {
      throw new Error('offline')
    }
    expect(await processOutbox(db, send, { force: true })).toEqual({ sent: 0, failed: 1 })
    expect((await outbox())[0].lastError).toBe('offline')
  })

  it('drops items the user can\'t see any more', async () => {
    await addEntry()
    await db.update(trips).set({ visibility: 'private' }).where(eq(trips.id, portugal.id))
    const { sent, send } = recorder()
    expect(await processOutbox(db, send, { force: true })).toEqual({ sent: 0, failed: 0 })
    expect(sent).toEqual([])
    expect(await outbox()).toEqual([])
  })
})
