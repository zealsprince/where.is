import type { Trip, User } from './db/schema.ts'
import { and, inArray, isNull, or } from 'drizzle-orm'
import { destinations, pings, trips } from './db/schema.ts'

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

export function destinationVisibleTo(user: Viewer) {
  return inArray(destinations.visibility, visibleVisibilities(user))
}

// A ping shows only when the viewer may see both the ping and its trip, if it has one
export function pingVisibleTo(user: Viewer, ping: { visibility: Trip['visibility'], tripVisibility: Trip['visibility'] | null }) {
  const visible = visibleVisibilities(user)
  return visible.includes(ping.visibility) && (ping.tripVisibility === null || visible.includes(ping.tripVisibility))
}

// The same rule in SQL, for a query that left joins trips onto pings
export function pingVisibleWhere(user: Viewer) {
  const visible = visibleVisibilities(user)
  return and(
    inArray(pings.visibility, visible),
    or(isNull(pings.tripId), inArray(trips.visibility, visible)),
  )
}
