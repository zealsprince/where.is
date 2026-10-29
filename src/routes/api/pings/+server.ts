import type { RequestHandler } from './$types'
import { json } from '@sveltejs/kit'
import { created, endpoint, notify, pick, PING_FIELDS, readBody } from '#lib/server/api.ts'
import { createPingCommand } from '#lib/server/commands.ts'
import { db } from '#lib/server/db/index.ts'
import { listPings } from '#lib/server/pings.ts'

export const GET: RequestHandler = () => {
  return json(listPings(db))
}

export const POST: RequestHandler = endpoint(async ({ request }) => {
  const body = await readBody(request)

  const { ping, geocodeFailed } = await createPingCommand(db, pick(body, PING_FIELDS), {
    notify: notify(body.notify),
  })
  return created({ ...ping, geocodeFailed })
})
