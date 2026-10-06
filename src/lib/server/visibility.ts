import type { Trip, User } from './db/schema.ts'
import { inArray } from 'drizzle-orm'
import { trips } from './db/schema.ts'

type Viewer = Pick<User, 'role'> | null

export function visibleVisibilities(user: Viewer): Trip['visibility'][] {
  if (!user)
    return ['public']
  if (user.role === 'owner')
    return ['public', 'guests', 'private']
  return ['public', 'guests']
}

export function tripVisibleTo(user: Viewer) {
  return inArray(trips.visibility, visibleVisibilities(user))
}
