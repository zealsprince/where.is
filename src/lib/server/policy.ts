import type { Column, SQL } from 'drizzle-orm'
import type { Db } from './db/client.ts'
import type { Destination, Photo, Trip, User } from './db/schema.ts'
import { and, eq, isNull, or, sql } from 'drizzle-orm'
import { accessRequests, apiKeys, dayTripPins, dayTrips, destinations, guests, homes, invites, journalEntries, legs, photos, stops, suggestions, trips } from './db/schema.ts'

// Every decision about who may see or change what is made here. The rest of the code asks, it never checks a role
// itself. Each rule comes twice: a yes or no for one row already loaded, and a condition for a query. The two have
// to agree, and policy.test.ts holds them to it

// ── Who is asking ──

// Whoever is reading, or null for someone who hasn't signed in. standIn is me looking at my own site the way one of my
// guests would: I'm their host, and nothing is mine
export type Viewer = (Pick<User, 'id' | 'role'> & { standIn?: boolean }) | null

export type Actor = NonNullable<Viewer>

type Querier = Pick<Db, 'select'>

// ── The site ──

// The one person OWNER_EMAIL names, who runs the site
export function isSiteOwner(user: Viewer) {
  return user?.role === 'owner'
}

// Who may keep trips, places and homes of their own. For now that's the site's owner alone
export function canOwn(user: Viewer): user is Actor {
  return isSiteOwner(user)
}

// The admin is where someone keeps their own things, so it's for anyone who can own them
export function canUseAdmin(user: Viewer): user is Actor {
  return canOwn(user)
}

export function canUseApi(user: Viewer): user is Actor {
  return canOwn(user)
}

// Looking at the site as a guest or a visitor would
export function canViewAs(user: Viewer) {
  return isSiteOwner(user)
}

// Photo uploads are why the site takes large bodies at all, and only someone with trips of their own uploads.
// Everyone else only ever sends a short form
export function takesLargeBodies(user: Viewer) {
  return canOwn(user)
}

// The postcard outbox holds everyone's mail, so pushing it along is for whoever runs the site
export function canRunOutbox(user: Viewer) {
  return isSiteOwner(user)
}

// ── Guests ──

// A stand-in reads as someone else entirely, so nothing is theirs even though the row is mine
function owns(viewer: Viewer, ownerId: number | null) {
  return Boolean(viewer && !viewer.standIn && ownerId !== null && viewer.id === ownerId)
}

function ownedBy(column: Column, actor: Viewer): SQL {
  return actor && !actor.standIn
    ? eq(column, actor.id)
    : sql`1 = 0`
}

// The owner column names someone this viewer is a guest of. Standing in as my own guest, that's me
function hostedBy(ownerId: Column, viewer: Actor): SQL {
  return viewer.standIn
    ? eq(ownerId, viewer.id)
    : sql`${ownerId} in (select ${guests.ownerId} from ${guests} where ${guests.guestId} = ${viewer.id})`
}

export async function isGuestOf(db: Querier, viewer: Viewer, ownerId: number) {
  if (!viewer)
    return false

  if (viewer.standIn)
    return viewer.id === ownerId

  return Boolean((await db.select({ id: guests.id })
    .from(guests)
    .where(and(eq(guests.ownerId, ownerId), eq(guests.guestId, viewer.id))))[0])
}

// ── Reading ──

type Visibility = Trip['visibility']

// Public is everyone's, guests is the owner's guests and the owner, private is the owner alone
async function visibleTo(db: Querier, viewer: Viewer, ownerId: number, visibility: Visibility) {
  if (visibility === 'public')
    return true

  if (!viewer)
    return false

  if (owns(viewer, ownerId))
    return true

  return visibility === 'guests' && await isGuestOf(db, viewer, ownerId)
}

function visibleWhere(ownerId: Column, visibility: Column, viewer: Viewer): SQL {
  if (!viewer)
    return eq(visibility, 'public')

  return or(
    eq(visibility, 'public'),
    ownedBy(ownerId, viewer),
    and(eq(visibility, 'guests'), hostedBy(ownerId, viewer)),
  )!
}

export function canReadTrip(db: Querier, viewer: Viewer, trip: Pick<Trip, 'ownerId' | 'visibility'>) {
  return visibleTo(db, viewer, trip.ownerId, trip.visibility)
}

// Takes an alias of trips too, for a query that joins it twice
export function tripsReadableBy(viewer: Viewer, table: { ownerId: Column, visibility: Column } = trips) {
  return visibleWhere(table.ownerId, table.visibility, viewer)
}

export function canReadDestination(db: Querier, viewer: Viewer, destination: Pick<Destination, 'ownerId' | 'visibility'>) {
  return visibleTo(db, viewer, destination.ownerId, destination.visibility)
}

export function destinationsReadableBy(viewer: Viewer) {
  return visibleWhere(destinations.ownerId, destinations.visibility, viewer)
}

// A photo can be held back further than its trip, never shown wider. Both of these go next to the trip's own check,
// not in its place
export async function canReadPhoto(db: Querier, viewer: Viewer, trip: Pick<Trip, 'ownerId'>, photo: Pick<Photo, 'visibility'>) {
  if (photo.visibility === null || owns(viewer, trip.ownerId))
    return true

  return photo.visibility === 'guests' && await isGuestOf(db, viewer, trip.ownerId)
}

export function photosReadableBy(viewer: Viewer): SQL {
  const open = isNull(photos.visibility)
  if (!viewer)
    return open

  return or(
    open,
    sql`${photos.tripId} in (select ${trips.id} from ${trips} where ${ownedBy(trips.ownerId, viewer)})`,
    and(eq(photos.visibility, 'guests'), sql`${photos.tripId} in (select ${trips.id} from ${trips} where ${hostedBy(trips.ownerId, viewer)})`),
  )!
}

// Where someone lives, and the legs out from there and back, go to them and the people they've let in
export async function canSeeHomesOf(db: Querier, viewer: Viewer, ownerId: number) {
  return owns(viewer, ownerId) || await isGuestOf(db, viewer, ownerId)
}

// ── Writing ──

// A trip's owner can change it. Anyone else who gets to, like someone tagged on it to edit, comes in here and only
// here: everything hung off a trip asks this through editableTripIds
export async function canEditTrip(_db: Querier, actor: Viewer, trip: Pick<Trip, 'ownerId'>) {
  return owns(actor, trip.ownerId)
}

export function tripsEditableBy(actor: Viewer) {
  return ownedBy(trips.ownerId, actor)
}

// Deleting a trip stays with its owner, whoever else may edit it. Asked before the photo files go, which can't come back
export function canDeleteTrip(actor: Viewer, trip: Pick<Trip, 'ownerId'>) {
  return owns(actor, trip.ownerId)
}

export function tripsDeletableBy(actor: Viewer) {
  return ownedBy(trips.ownerId, actor)
}

function editableTripIds(actor: Viewer): SQL {
  return sql`select ${trips.id} from ${trips} where ${tripsEditableBy(actor)}`
}

export function stopsEditableBy(actor: Viewer) {
  return sql`${stops.tripId} in (${editableTripIds(actor)})`
}

export function legsEditableBy(actor: Viewer) {
  return sql`${legs.tripId} in (${editableTripIds(actor)})`
}

export function entriesEditableBy(actor: Viewer) {
  return sql`${journalEntries.tripId} in (${editableTripIds(actor)})`
}

export function photosEditableBy(actor: Viewer) {
  return sql`${photos.tripId} in (${editableTripIds(actor)})`
}

export function dayTripsEditableBy(actor: Viewer) {
  return sql`${dayTrips.stopId} in (select ${stops.id} from ${stops} where ${stopsEditableBy(actor)})`
}

export function pinsEditableBy(actor: Viewer) {
  return sql`${dayTripPins.dayTripId} in (select ${dayTrips.id} from ${dayTrips} where ${dayTripsEditableBy(actor)})`
}

export function canEditDestination(actor: Viewer, destination: Pick<Destination, 'ownerId'>) {
  return owns(actor, destination.ownerId)
}

export function destinationsEditableBy(actor: Viewer) {
  return ownedBy(destinations.ownerId, actor)
}

export function homesEditableBy(actor: Viewer) {
  return ownedBy(homes.ownerId, actor)
}

export function requestsEditableBy(actor: Viewer) {
  return ownedBy(accessRequests.ownerId, actor)
}

// The ones put to this actor. Whoever made a suggestion can only take it back, through its userId
export function suggestionsEditableBy(actor: Viewer) {
  return ownedBy(suggestions.ownerId, actor)
}

export function invitesEditableBy(actor: Viewer) {
  return ownedBy(invites.createdBy, actor)
}

export function apiKeysEditableBy(actor: Viewer) {
  return ownedBy(apiKeys.userId, actor)
}

// The guests someone has let in, theirs to rename or show out
export function guestsEditableBy(actor: Viewer) {
  return ownedBy(guests.ownerId, actor)
}
