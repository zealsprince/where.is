import type { Email } from './email.ts'
import type { Send } from './notifications.ts'
import { eq } from 'drizzle-orm'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createDb } from './db/client.ts'
import { runMigrations } from './db/migrate.ts'
import { notifications, pings, trips, users } from './db/schema.ts'
import { DEBOUNCE_MS, enqueue, enqueuePing, MAX_ATTEMPTS, notifyTripPublished, processOutbox, recipientsFor } from './notifications.ts'
import { createPing } from './pings.ts'
import { follow } from './subscriptions.ts'
import { addJournalEntry } from './trips.ts'

vi.mock('$app/env/private', () => ({ ORIGIN: 'https://where.example', RESEND_API_KEY: undefined, EMAIL_FROM: 'test@example.com' }))

let db: ReturnType<typeof createDb>

function user(email: string, values: Partial<typeof users.$inferInsert> = {}) {
  return db.insert(users).values({ email, ...values }).returning().get()
}

function trip(slug: string, visibility: 'public' | 'guests' | 'private' = 'guests') {
  return db.insert(trips).values({
    slug,
    title: `Trip ${slug}`,
    startDate: '2026-05-01',
    visibility,
  }).returning().get()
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
const outbox = () => db.select().from(notifications).all()

beforeEach(() => {
  db = createDb(':memory:')
  runMigrations(db)
})

describe('recipientsFor', () => {
  it('picks followers who can see the trip and leaves the owner out', () => {
    const portugal = trip('portugal')
    const other = trip('other')
    const hidden = trip('hidden', 'private')
    const follower = user('follower@example.com')
    const everything = user('everything@example.com')
    const owner = user('owner@example.com', { role: 'owner' })
    const elsewhere = user('elsewhere@example.com')

    follow(db, follower.id, portugal.id)
    follow(db, everything.id, null)
    follow(db, everything.id, portugal.id)
    follow(db, owner.id, null)
    follow(db, owner.id, portugal.id)
    follow(db, elsewhere.id, other.id)

    expect(recipientsFor(db, portugal.id).map(row => row.email)).toEqual(['follower@example.com', 'everything@example.com'])
    expect(recipientsFor(db, hidden.id)).toEqual([])
  })
})

describe('enqueue', () => {
  it('merges photos into an unsent row', () => {
    const portugal = trip('portugal')
    const guest = user('guest@example.com')
    follow(db, guest.id, portugal.id)

    enqueue(db, { kind: 'photos', tripId: portugal.id, count: 2 })
    enqueue(db, { kind: 'photos', tripId: portugal.id, count: 3 })
    expect(outbox().map(row => [row.kind, row.count])).toEqual([
      ['photos', 5],
    ])

    db.update(notifications).set({
      sentAt: new Date().toISOString(),
    }).run()
    enqueue(db, { kind: 'photos', tripId: portugal.id })
    expect(outbox().map(row => row.count)).toEqual([5, 1])
  })

  it('skips private trips when publishing', () => {
    const hidden = trip('hidden', 'private')
    user('guest@example.com')
    expect(notifyTripPublished(db, hidden)).toBe(0)
    expect(outbox()).toEqual([])
  })
})

describe('processOutbox', () => {
  let portugal: ReturnType<typeof trip>

  beforeEach(() => {
    portugal = trip('portugal')
    follow(db, user('en@example.com').id, portugal.id)
  })

  function addEntry(title?: string) {
    const entry = addJournalEntry(db, portugal.id, { date: '2026-05-09', title, body: 'Text' })
    enqueue(db, { kind: 'journal', tripId: portugal.id, refId: entry.id })
  }

  it('waits for the debounce, then sends one email per user with everything in it', async () => {
    addEntry('Porto at night')
    enqueue(db, { kind: 'photos', tripId: portugal.id, count: 3 })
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
    const token = db.select().from(users).get()!.unsubscribeToken
    expect(token).toMatch(/^[\w-]{43}$/)
    expect(sent[0].text).toContain(`Stop all postcards: https://where.example/unsubscribe/${token}`)
    expect(sent[0].html).toContain('Porto at night')
    expect(sent[0].html).toContain(`href="https://where.example/unsubscribe/${token}"`)
    expect(sent[0].headers).toEqual({ 'List-Unsubscribe': `<https://where.example/unsubscribe/${token}>` })
    expect(outbox().every(row => row.sentAt)).toBe(true)

    expect(await processOutbox(db, send, {
      now: later(DEBOUNCE_MS * 2),
    })).toEqual({ sent: 0, failed: 0 })
  })

  it('writes in the user\'s language', async () => {
    db.update(users).set({ locale: 'de' }).run()
    addEntry()
    const { sent, send } = recorder()
    await processOutbox(db, send, { force: true })
    expect(sent[0].subject).toBe('Neues von unterwegs')
    expect(sent[0].text).toContain('- Neuer Tagebucheintrag: 09.05.2026')
  })

  it('sends right away when forced', async () => {
    addEntry()
    const { sent, send } = recorder()
    expect(await processOutbox(db, send, { force: true })).toEqual({ sent: 1, failed: 0 })
    expect(sent).toHaveLength(1)
  })

  it('backs off after a failure and gives up after six', async () => {
    addEntry()
    const { sent, send } = recorder({ message: 'nope' })
    let now = new Date()

    expect(await processOutbox(db, send, { now, force: true })).toEqual({ sent: 0, failed: 1 })
    let [row] = outbox()
    expect(row.attempts).toBe(1)
    expect(row.lastError).toBe('nope')
    expect(row.nextAttemptAt).toBe(new Date(now.getTime() + 2 * 60_000).toISOString())

    expect(await processOutbox(db, send, { now, force: true })).toEqual({ sent: 0, failed: 0 })

    for (let attempt = 2; attempt <= MAX_ATTEMPTS; attempt++) {
      now = new Date(outbox()[0].nextAttemptAt!)
      await processOutbox(db, send, { now, force: true })
    }
    ;[row] = outbox()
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
    addEntry()
    const send: Send = async () => {
      throw new Error('offline')
    }
    expect(await processOutbox(db, send, { force: true })).toEqual({ sent: 0, failed: 1 })
    expect(outbox()[0].lastError).toBe('offline')
  })

  it('drops items the user can\'t see any more', async () => {
    addEntry()
    db.update(trips).set({ visibility: 'private' }).where(eq(trips.id, portugal.id)).run()
    const { sent, send } = recorder()
    expect(await processOutbox(db, send, { force: true })).toEqual({ sent: 0, failed: 0 })
    expect(sent).toEqual([])
    expect(outbox()).toEqual([])
  })
})

describe('pings', () => {
  let portugal: ReturnType<typeof trip>

  beforeEach(() => {
    portugal = trip('portugal')
    follow(db, user('everything@example.com').id, null)
    follow(db, user('trip@example.com').id, portugal.id)
    follow(db, user('owner@example.com', { role: 'owner' }).id, null)
  })

  function ping(values: { place?: string, note?: string, visibility?: string, tripId?: number } = {}) {
    return createPing(db, {
      place: 'Lisbon',
      lat: '38.72',
      lng: '-9.14',
      ...values,
      tripId: values.tripId === undefined
        ? undefined
        : String(values.tripId),
    })
  }

  const recipients = () => outbox().map(row => db.select().from(users).where(eq(users.id, row.userId)).get()!.email)

  it('sends a ping without a trip to everything-followers only', () => {
    expect(enqueuePing(db, ping())).toBe(1)
    expect(recipients()).toEqual(['everything@example.com'])
    expect(outbox()[0]).toMatchObject({ kind: 'ping', tripId: null })
  })

  it('also sends a trip\'s ping to the trip\'s followers', () => {
    expect(enqueuePing(db, ping({ tripId: portugal.id }))).toBe(2)
    expect(recipients()).toEqual(['everything@example.com', 'trip@example.com'])
  })

  it('sends a private ping to nobody', () => {
    expect(enqueuePing(db, ping({ visibility: 'private' }))).toBe(0)
    expect(recipientsFor(db, null, 'private')).toEqual([])
    expect(outbox()).toEqual([])
  })

  it('leaves out followers who can\'t see the ping\'s trip', () => {
    const hidden = trip('hidden', 'private')
    expect(enqueuePing(db, ping({ tripId: hidden.id, visibility: 'public' }))).toBe(0)
  })

  it('lists check-ins in the digest, with tripless ones under their own heading', async () => {
    enqueuePing(db, ping({ tripId: portugal.id, note: 'Pastéis in Belém' }))
    enqueuePing(db, ping({ place: 'Berlin' }))
    const { sent, send } = recorder()
    expect(await processOutbox(db, send, { force: true })).toEqual({ sent: 2, failed: 0 })

    const everything = sent.find(email => email.to === 'everything@example.com')!
    expect(everything.text).toContain('Trip portugal\n- Checked in at Lisbon\n  Pastéis in Belém\nhttps://where.example/trips/portugal\n\nCheck-ins\n- Checked in at Berlin\nhttps://where.example/')
    expect(sent.find(email => email.to === 'trip@example.com')!.text).not.toContain('Berlin')
  })

  it('writes check-ins in German', async () => {
    db.update(users).set({ locale: 'de' }).run()
    enqueuePing(db, ping())
    const { sent, send } = recorder()
    await processOutbox(db, send, { force: true })
    expect(sent[0].text).toContain('Check-ins\n- Eingecheckt in Lisbon')
  })

  it('drops a ping that got hidden or deleted before sending', async () => {
    const hidden = ping({ visibility: 'guests' })
    enqueuePing(db, hidden)
    enqueuePing(db, ping({ place: 'Gone' }))
    db.update(pings).set({ visibility: 'private' }).where(eq(pings.id, hidden.id)).run()
    db.delete(pings).where(eq(pings.place, 'Gone')).run()
    const { sent, send } = recorder()
    expect(await processOutbox(db, send, { force: true })).toEqual({ sent: 0, failed: 0 })
    expect(sent).toEqual([])
    expect(outbox()).toEqual([])
  })
})
