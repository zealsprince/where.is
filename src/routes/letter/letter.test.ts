import type { RequestEvent } from '@sveltejs/kit'
import { eq } from 'drizzle-orm'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { db } from '#lib/server/db/index.ts'
import { runMigrations } from '#lib/server/db/migrate.ts'
import { users } from '#lib/server/db/schema.ts'
import { POST } from './+server.ts'

vi.mock('$app/env/private', () => ({
  DATABASE_PATH: ':memory:',
  ORIGIN: 'https://where.example',
}))

type Reader = typeof users.$inferSelect

beforeAll(() => {
  runMigrations(db)
})

function reader(email: string, role: 'owner' | 'guest') {
  return db.insert(users).values({ email, role }).returning().get()
}

// What the letter's own fetch sends, with the cookies it sets caught
function read(user: Reader | null, viewingAs: string | null = null) {
  const set = vi.fn()
  const event = {
    request: new Request('https://where.example/letter', {
      method: 'POST',
      headers: { 'x-letter': 'fetch' },
    }),
    cookies: { set },
    locals: { user, viewingAs },
    url: new URL('https://where.example/letter'),
  } as unknown as RequestEvent
  return {
    response: POST(event as never),
    set,
  }
}

const readAt = (id: number) => db.select({ at: users.letterReadAt }).from(users).where(eq(users.id, id)).get()?.at

describe('reading the letter', () => {
  it('remembers it in a cookie for a visitor', async () => {
    const { response, set } = read(null)

    expect((await response).status).toBe(204)
    expect(set).toHaveBeenCalledWith('letter', '1', expect.objectContaining({ path: '/' }))
  })

  it('remembers it on a guest\'s account, and leaves mine and a preview alone', async () => {
    const guest = reader('guest@example.com', 'guest')
    const owner = reader('owner@example.com', 'owner')
    const stand = reader('stand-in@example.com', 'guest')

    await read(guest).response
    await read(owner).response
    await read(stand, 'guest').response

    expect(readAt(guest.id)).toBeTruthy()
    expect(readAt(owner.id)).toBeNull()
    expect(readAt(stand.id)).toBeNull()
  })
})
