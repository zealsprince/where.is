import { describe, expect, it, vi } from 'vitest'
import { createDb } from './db/client.ts'
import { runMigrations } from './db/migrate.ts'
import { notifications, users } from './db/schema.ts'
import { enqueue, runOutbox } from './notifications.ts'
import { follow } from './subscriptions.ts'
import { createTrip } from './trips.ts'

vi.mock('$app/env/private', () => ({ ORIGIN: 'https://where.example', RESEND_API_KEY: undefined, EMAIL_FROM: 'test@example.com' }))

describe('with postcards switched off', () => {
  it('queues nothing for a follower and sends nothing', async () => {
    const db = createDb(':memory:')
    runMigrations(db)
    const guest = db.insert(users).values({ email: 'guest@example.com' }).returning().get()
    const trip = createTrip(db, { title: 'Porto', startDate: '2026-05-01', visibility: 'guests' })
    follow(db, guest.id, null)

    expect(enqueue(db, { kind: 'trip', tripId: trip.id })).toBe(0)
    expect(db.select().from(notifications).all()).toEqual([])
    expect(await runOutbox(db, { force: true })).toEqual({ sent: 0, failed: 0, busy: false })
  })
})
