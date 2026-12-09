import type { Column, SQL } from 'drizzle-orm'
import type { SpacesMode } from '../spaces.ts'
import type { Db } from './db/client.ts'
import type { Destination, Photo, Trip, TripMember, User } from './db/schema.ts'
import { and, eq, isNull, or, sql } from 'drizzle-orm'
import { accessRequests, apiKeys, dayTripPins, dayTrips, destinations, guests, homes, invites, journalEntries, legs, photos, stops, suggestions, tripMembers, trips, users } from './db/schema.ts'

// Every decision about who may see or change what is made here. The rest of the code asks, it never checks a role
// itself. Each rule comes twice: a yes or no for one row already loaded, and a condition for a query. The two have
// to agree, and policy.test.ts holds them to it

// ── Who is asking ──

// Whoever is reading, or null for someone who hasn't signed in. standIn is me looking at my own site the way one of my
// guests would: I'm their host, and nothing is mine
export type Viewer = (Pick<User, 'id' | 'role'> & Partial<Pick<User, 'handle' | 'space'>> & { standIn?: boolean }) | null

export type Actor = NonNullable<Viewer>

type Querier = Pick<Db, 'select'>

// ── The site ──

// The one person OWNER_EMAIL names, who runs the site
export function isSiteOwner(user: Viewer) {
  return user?.role === 'owner'
}

// ── Spaces ──

// SPACES, set once at boot. Off until then, so nothing reading the policy before boot ever sees a traveller
let mode: SpacesMode = 'off'

export function setSpacesMode(next: SpacesMode) {
  mode = next
}

export function spacesMode() {
  return mode
}

// Someone with a space of their own at /@handle. Under off nobody is, whatever their row says: the spaces and all
// that's in them stay in the database, out of reach. A stand-in is never anyone's traveller
export function isTraveller(user: Viewer) {
  return mode !== 'off' && Boolean(user && !user.standIn && user.role !== 'owner' && user.handle && user.space === 'active')
}

// The users who may keep anything right now, as a condition on the users table: me, and the travellers. An owner
// column pointing outside this names someone whose things nobody else may see, a space taken away or switched off
function keepers(): SQL {
  return mode === 'off'
    ? siteOwners()
    : or(siteOwners(), and(eq(users.space, 'active'), sql`${users.handle} is not null`))!
}

function keptByKeeper(ownerId: Column): SQL {
  return sql`${ownerId} in (select ${users.id} from ${users} where ${keepers()})`
}

async function isKeeper(db: Querier, ownerId: number) {
  return Boolean((await db.select({ id: users.id }).from(users).where(and(eq(users.id, ownerId), keepers())))[0])
}

// The site's owner as a condition on the users table, whose space is the site's root
export function siteOwners(): SQL {
  return eq(users.role, 'owner')
}

// Anyone who could hold a space of their own: everyone but me
export function spaceHolders(): SQL {
  return eq(users.role, 'guest')
}

// The travellers whose spaces are open right now, as a condition on the users table. Nobody's while spaces are off
export function openSpaces(): SQL {
  return mode === 'off'
    ? sql`1 = 0`
    : and(spaceHolders(), eq(users.space, 'active'), sql`${users.handle} is not null`)!
}

// The user whose space /@handle is, as a condition. Only a traveller's, never mine: mine is the site itself
export function spaceAt(handle: string): SQL {
  return and(eq(users.handle, handle), openSpaces())!
}

// Whether someone signed out could get anywhere by signing in to start a space
export function spacesOffered() {
  return mode === 'request' || mode === 'open'
}

// Handing out spaces and answering for them is mine, and only while there are spaces at all
export function canManageTravellers(user: Viewer): user is Actor {
  return mode !== 'off' && isSiteOwner(user)
}

// Someone signed in who hasn't a space yet, and could start one: by asking me under request, or straight away under
// open. One that was taken away stays taken away until I give it back
function couldStartSpace(user: Viewer): user is Actor {
  return Boolean(user && !user.standIn && !isSiteOwner(user) && !user.space)
}

export function canAskForSpace(user: Viewer): user is Actor {
  return mode === 'request' && couldStartSpace(user)
}

export function canOpenSpace(user: Viewer): user is Actor {
  return mode === 'open' && couldStartSpace(user)
}

// A request already made can be taken back while it waits
export function canWithdrawSpaceRequest(user: Viewer): user is Actor {
  return mode !== 'off' && Boolean(user && !user.standIn && user.space === 'requested')
}

// The handle is the traveller's to change. Mine has no handle
export function canRenameSpace(user: Viewer): user is Actor {
  return isTraveller(user)
}

// The page about one's own space: for a traveller to see and rename it, and for anyone who could start one or is
// waiting on an answer
export function hasSpacePage(user: Viewer): user is Actor {
  return isTraveller(user) || canAskForSpace(user) || canOpenSpace(user) || canWithdrawSpaceRequest(user)
}

// Deleting a space takes everything in it for good, files and all, so it's the most dangerous thing anyone can do
// here. I may delete a traveller's, open or taken away, and a traveller their own while it's open. Mine is the site
// itself and is never a space that can go: the role check sees to that. Someone who only asked has nothing to delete
export function canDeleteSpace(actor: Viewer, target: Pick<User, 'id' | 'role' | 'space'>): actor is Actor {
  if (target.role === 'owner' || (target.space !== 'active' && target.space !== 'closed'))
    return false

  if (actor && isTraveller(actor))
    return actor.id === target.id

  return canManageTravellers(actor)
}

// The same as a condition on the users table, which every statement in a deletion goes through
export function spacesDeletableBy(actor: Viewer): SQL {
  const held = and(spaceHolders(), or(eq(users.space, 'active'), eq(users.space, 'closed')))!
  if (actor && isTraveller(actor))
    return and(held, eq(users.id, actor.id))!

  return canManageTravellers(actor)
    ? held
    : sql`1 = 0`
}

// Whether the space this page belongs to is this viewer's own, the one place they can edit it from
export function isSpaceOwner(viewer: Viewer, ownerId: number) {
  return keeps(viewer, ownerId)
}

// ── Owning ──

// Who may keep trips, places and homes of their own: me, and the travellers while spaces are on
export function canOwn(user: Viewer): user is Actor {
  return isSiteOwner(user) || isTraveller(user)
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

// ── Room for photos ──

// SPACE_PHOTO_LIMIT, set once at boot: how many photos a traveller's space holds unless I've said otherwise for them
let photoAllowance = 500

export function setPhotoAllowance(next: number) {
  photoAllowance = next
}

export function defaultPhotoLimit() {
  return photoAllowance
}

// How many photos the space of whoever owns a trip may hold, null for no limit. Mine has none, it's the site's. A
// traveller's is what I set for them, or the allowance. Every photo on their trips counts, an editor's too, since
// it's their space the files fill
export function photoLimitOf(owner: Pick<User, 'id' | 'role' | 'photoLimit'>) {
  return isSiteOwner(owner)
    ? null
    : owner.photoLimit ?? photoAllowance
}

// Photo uploads are why the site takes large bodies at all. Someone with trips of their own uploads anywhere they can
// reach. An editor gets the large limit for one upload to one trip they edit, named by its slug, and never otherwise:
// every other form is a few short fields, and the hook asks before anything has read the body
export async function takesLargeBodies(db: Querier, user: Viewer, upload?: { tripSlug: string }) {
  if (canOwn(user))
    return true

  if (!user || !upload)
    return false

  return Boolean((await db.select({ id: trips.id })
    .from(trips)
    .where(and(eq(trips.slug, upload.tripSlug), tripsContributableBy(user))))[0])
}

// The postcard outbox holds everyone's mail, so seeing it and pushing it along is for whoever runs the site
export function canRunOutbox(user: Viewer) {
  return isSiteOwner(user)
}

// ── Guests ──

// A stand-in reads as someone else entirely, so nothing is theirs even though the row is mine. This is a row being
// someone's own, like a photo they put up or a trip they're on. Keeping trips, places and homes is keeps
function owns(viewer: Viewer, ownerId: number | null) {
  return Boolean(viewer && !viewer.standIn && ownerId !== null && viewer.id === ownerId)
}

function ownedBy(column: Column, actor: Viewer): SQL {
  return actor && !actor.standIn
    ? eq(column, actor.id)
    : sql`1 = 0`
}

// The roots, trips and places and homes and the people let in to see them, are only ever kept by someone who may own
// things right now. A traveller whose space is switched off or taken away keeps their rows and nothing in them
function keeps(viewer: Viewer, ownerId: number | null) {
  return canOwn(viewer) && owns(viewer, ownerId)
}

function keptBy(column: Column, actor: Viewer): SQL {
  return canOwn(actor)
    ? ownedBy(column, actor)
    : sql`1 = 0`
}

// The owner column names someone this viewer is a guest of. Standing in as my own guest, that's me
function hostedBy(ownerId: Column, viewer: Actor): SQL {
  return viewer.standIn
    ? eq(ownerId, viewer.id)
    : sql`${ownerId} in (select ${guests.ownerId} from ${guests} where ${guests.guestId} = ${viewer.id})`
}

// Being someone's guest only counts while they have a space to be a guest in
export async function isGuestOf(db: Querier, viewer: Viewer, ownerId: number) {
  if (!viewer)
    return false

  if (viewer.standIn)
    return viewer.id === ownerId

  return Boolean((await db.select({ id: guests.id })
    .from(guests)
    .where(and(eq(guests.ownerId, ownerId), eq(guests.guestId, viewer.id), keptByKeeper(guests.ownerId))))[0])
}

// ── Members ──

export type MemberKind = TripMember['kind']

// Someone a trip's owner put on it. A stand-in is me looking as a guest, and nobody I've put on anything
export async function membershipOf(db: Querier, viewer: Viewer, tripId: number): Promise<MemberKind | null> {
  if (!viewer || viewer.standIn)
    return null

  return (await db.select({ kind: tripMembers.kind })
    .from(tripMembers)
    .where(and(eq(tripMembers.tripId, tripId), eq(tripMembers.userId, viewer.id))))[0]?.kind ?? null
}

// The trip column names one this viewer is on, as an editor when editors is set
function memberOn(tripId: Column, viewer: Viewer, editors = false): SQL {
  if (!viewer || viewer.standIn)
    return sql`1 = 0`

  const theirs = editors
    ? and(eq(tripMembers.userId, viewer.id), eq(tripMembers.kind, 'editor'))
    : eq(tripMembers.userId, viewer.id)
  return sql`${tripId} in (select ${tripMembers.tripId} from ${tripMembers} where ${theirs})`
}

// Who was on a trip and who added what to it are names, and names are for signed-in readers. A visitor sees the trip
// with nobody on it
export function canSeeNames(viewer: Viewer): viewer is Actor {
  return viewer !== null
}

// Who's on a trip is its owner's to say, like its title and visibility
export function membersEditableBy(actor: Viewer) {
  return sql`${tripMembers.tripId} in (select ${trips.id} from ${trips} where ${tripsEditableBy(actor)})`
}

// Anyone put on a trip can take themselves off it, without asking its owner
export function membershipsLeavableBy(actor: Viewer) {
  return ownedBy(tripMembers.userId, actor)
}

// Only the owner's own guests can be put on a trip of theirs. The user column names one of this actor's guests
export function taggableBy(user: Column, actor: Viewer): SQL {
  return sql`${user} in (select ${guests.guestId} from ${guests} where ${guestsEditableBy(actor)})`
}

// ── Reading ──

type Visibility = Trip['visibility']

// Public is everyone's, guests is the owner's guests and the owner, private is the owner alone. All of it only while
// its owner may keep things: a space switched off or taken away is shut to everyone, public or not
async function visibleTo(db: Querier, viewer: Viewer, ownerId: number, visibility: Visibility) {
  if (!await isKeeper(db, ownerId))
    return false

  if (visibility === 'public')
    return true

  if (!viewer)
    return false

  if (keeps(viewer, ownerId))
    return true

  return visibility === 'guests' && await isGuestOf(db, viewer, ownerId)
}

function shown(ownerId: Column, visibility: Column, viewer: Viewer): SQL {
  if (!viewer)
    return eq(visibility, 'public')

  return or(
    eq(visibility, 'public'),
    keptBy(ownerId, viewer),
    and(eq(visibility, 'guests'), hostedBy(ownerId, viewer)),
  )!
}

function visibleWhere(ownerId: Column, visibility: Column, viewer: Viewer): SQL {
  return and(keptByKeeper(ownerId), shown(ownerId, visibility, viewer))!
}

// Whoever was on a trip sees it, private or not, as long as its owner's space is open
export async function canReadTrip(db: Querier, viewer: Viewer, trip: Pick<Trip, 'id' | 'ownerId' | 'visibility'>) {
  if (await visibleTo(db, viewer, trip.ownerId, trip.visibility))
    return true

  return await membershipOf(db, viewer, trip.id) !== null && await isKeeper(db, trip.ownerId)
}

// Takes an alias of trips too, for a query that joins it twice
export function tripsReadableBy(viewer: Viewer, table: { id: Column, ownerId: Column, visibility: Column } = trips) {
  if (!viewer)
    return visibleWhere(table.ownerId, table.visibility, viewer)

  return and(keptByKeeper(table.ownerId), or(shown(table.ownerId, table.visibility, viewer), memberOn(table.id, viewer)))!
}

export function canReadDestination(db: Querier, viewer: Viewer, destination: Pick<Destination, 'ownerId' | 'visibility'>) {
  return visibleTo(db, viewer, destination.ownerId, destination.visibility)
}

export function destinationsReadableBy(viewer: Viewer) {
  return visibleWhere(destinations.ownerId, destinations.visibility, viewer)
}

// A photo can be held back further than its trip, never shown wider. Both of these go next to the trip's own check,
// not in its place. Whoever put a photo up still sees it after holding it back to the owner
export async function canReadPhoto(db: Querier, viewer: Viewer, trip: Pick<Trip, 'ownerId'>, photo: Pick<Photo, 'visibility' | 'addedBy'>) {
  if (photo.visibility === null || keeps(viewer, trip.ownerId) || owns(viewer, photo.addedBy))
    return true

  return photo.visibility === 'guests' && await isGuestOf(db, viewer, trip.ownerId)
}

export function photosReadableBy(viewer: Viewer): SQL {
  const open = isNull(photos.visibility)
  if (!viewer)
    return open

  return or(
    open,
    sql`${photos.tripId} in (select ${trips.id} from ${trips} where ${keptBy(trips.ownerId, viewer)})`,
    ownedBy(photos.addedBy, viewer),
    and(eq(photos.visibility, 'guests'), sql`${photos.tripId} in (select ${trips.id} from ${trips} where ${hostedBy(trips.ownerId, viewer)})`),
  )!
}

// Where someone lives, and the legs out from there and back, go to them and the people they've let in
export async function canSeeHomesOf(db: Querier, viewer: Viewer, ownerId: number) {
  return keeps(viewer, ownerId) || await isGuestOf(db, viewer, ownerId)
}

// ── Writing ──

// The trip's own row: its title, slug, dates, look and visibility, and who's on it. That stays with its owner, whoever
// else is on it. Adding to a trip is canContributeTo
export async function canEditTrip(_db: Querier, actor: Viewer, trip: Pick<Trip, 'ownerId'>) {
  return keeps(actor, trip.ownerId)
}

export function tripsEditableBy(actor: Viewer) {
  return keptBy(trips.ownerId, actor)
}

// Adding stops, legs, day trips, pins, entries and photos to a trip, and changing them: its owner and anyone it names
// as an editor. Everything hung off a trip asks this, through editableTripIds, and nothing else lets an editor in
// An editor on a trip whose owner's space is shut adds nothing to it
export async function canContributeTo(db: Querier, actor: Viewer, trip: Pick<Trip, 'id' | 'ownerId'>) {
  if (keeps(actor, trip.ownerId))
    return true

  return await membershipOf(db, actor, trip.id) === 'editor' && await isKeeper(db, trip.ownerId)
}

export function tripsContributableBy(actor: Viewer) {
  return or(keptBy(trips.ownerId, actor), and(memberOn(trips.id, actor, true), keptByKeeper(trips.ownerId)))!
}

// What an editor wrote or put up is theirs to change. Everyone else's on the trip, the owner's above all, isn't: an
// editor adds to the trip and never rewrites it. Asked once for a trip, then of each entry and photo on it
export async function canEditAdditions(db: Querier, actor: Viewer, trip: Pick<Trip, 'id' | 'ownerId'>): Promise<(row: { addedBy: number | null }) => boolean> {
  if (keeps(actor, trip.ownerId))
    return () => true

  if (!await canContributeTo(db, actor, trip))
    return () => false

  return row => owns(actor, row.addedBy)
}

// Deleting a trip stays with its owner, whoever else may edit it. Asked before the photo files go, which can't come back
export function canDeleteTrip(actor: Viewer, trip: Pick<Trip, 'ownerId'>) {
  return keeps(actor, trip.ownerId)
}

export function tripsDeletableBy(actor: Viewer) {
  return keptBy(trips.ownerId, actor)
}

function editableTripIds(actor: Viewer): SQL {
  return sql`select ${trips.id} from ${trips} where ${tripsContributableBy(actor)}`
}

// An entry or photo on a trip this actor adds to, that's either their own trip or their own addition
function additionEditable(tripId: Column, addedBy: Column, actor: Viewer): SQL {
  return and(
    sql`${tripId} in (${editableTripIds(actor)})`,
    or(
      sql`${tripId} in (select ${trips.id} from ${trips} where ${tripsEditableBy(actor)})`,
      ownedBy(addedBy, actor),
    ),
  )!
}

export function stopsEditableBy(actor: Viewer) {
  return sql`${stops.tripId} in (${editableTripIds(actor)})`
}

export function legsEditableBy(actor: Viewer) {
  return sql`${legs.tripId} in (${editableTripIds(actor)})`
}

export function entriesEditableBy(actor: Viewer) {
  return additionEditable(journalEntries.tripId, journalEntries.addedBy, actor)
}

export function photosEditableBy(actor: Viewer) {
  return additionEditable(photos.tripId, photos.addedBy, actor)
}

export function dayTripsEditableBy(actor: Viewer) {
  return sql`${dayTrips.stopId} in (select ${stops.id} from ${stops} where ${stopsEditableBy(actor)})`
}

export function pinsEditableBy(actor: Viewer) {
  return sql`${dayTripPins.dayTripId} in (select ${dayTrips.id} from ${dayTrips} where ${dayTripsEditableBy(actor)})`
}

export function canEditDestination(actor: Viewer, destination: Pick<Destination, 'ownerId'>) {
  return keeps(actor, destination.ownerId)
}

export function destinationsEditableBy(actor: Viewer) {
  return keptBy(destinations.ownerId, actor)
}

export function homesEditableBy(actor: Viewer) {
  return keptBy(homes.ownerId, actor)
}

export function requestsEditableBy(actor: Viewer) {
  return keptBy(accessRequests.ownerId, actor)
}

// The ones put to this actor. Whoever made a suggestion can only take it back, through its userId
export function suggestionsEditableBy(actor: Viewer) {
  return keptBy(suggestions.ownerId, actor)
}

export function invitesEditableBy(actor: Viewer) {
  return keptBy(invites.createdBy, actor)
}

export function apiKeysEditableBy(actor: Viewer) {
  return keptBy(apiKeys.userId, actor)
}

// The guests someone has let in, theirs to rename or show out
export function guestsEditableBy(actor: Viewer) {
  return keptBy(guests.ownerId, actor)
}
