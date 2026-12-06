import type { Photo, Trip, User } from './db/schema.ts'
import { inArray, isNull, or } from 'drizzle-orm'
import { destinations, photos, trips } from './db/schema.ts'

export type Viewer = Pick<User, 'role'> | null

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

export function destinationVisibleTo(user: Viewer) {
  return inArray(destinations.visibility, visibleVisibilities(user))
}

// A photo can be held back further than its trip, never shown wider. This goes next to the trip's own check in a
// query, not in its place
export function photoVisibleTo(user: Viewer) {
  const open = isNull(photos.visibility)
  const held = visibleVisibilities(user).filter((visibility): visibility is NonNullable<Photo['visibility']> => visibility !== 'public')

  return held.length
    ? or(open, inArray(photos.visibility, held))
    : open
}
