import { describe, expect, it, vi } from 'vitest'
import { notifications, users } from './db/schema.ts'
import { testDb } from './db/testing.ts'
import { enqueue, runOutbox } from './notifications.ts'
import { follow } from './subscriptions.ts'
import { createTrip } from './trips.ts'

vi.mock('$app/env/private', () => ({ ORIGIN: 'https://where.example', RESEND_API_KEY: undefined, EMAIL_FROM: 'test@example.com' }))

describe('with postcards switched off', () => {
  it('queues nothing for a follower and sends nothing', async () => {
    const db = await testDb()
    const [guest] = await db.insert(users).values({ email: 'guest@example.com' }).returning()
    const trip = await createTrip(db, { title: 'Porto', startDate: '2026-05-01', visibility: 'guests' })
    await follow(db, guest.id, null)

    expect(await enqueue(db, { kind: 'trip', tripId: trip.id })).toBe(0)
    expect(await db.select().from(notifications)).toEqual([])
    expect(await runOutbox(db, { force: true })).toEqual({ sent: 0, failed: 0, busy: false })
  })
})
