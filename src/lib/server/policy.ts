import type { Column, SQL } from 'drizzle-orm'
import type { LatLng } from '../geo.ts'
import type { SpacesMode } from '../spaces.ts'
import type { Db } from './db/client.ts'
import type { Destination, Leg, Photo, Trip, TripMember, User } from './db/schema.ts'
import { and, desc, eq, inArray, isNotNull, isNull, or, sql } from 'drizzle-orm'
import { km } from '../geo.ts'
import { normalizeHandle } from '../spaces.ts'
import { HOMES_UNSET, narrower, SOMEDAY_UNSET } from '../visibility.ts'
import { accessRequests, apiKeys, dayTripPins, dayTrips, destinations, guests, homes, invites, journalEntries, legs, photos, siteSettings, stops, suggestions, tripMembers, trips, users } from './db/schema.ts'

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

// With spaces on, my space moves to /@handle once I've picked a handle, and the site's root becomes a landing page of
// its own. Until I pick one it stays at the root, so switching spaces on moves nothing by surprise
export function landingShown(owner: Viewer | undefined) {
  return mode !== 'off' && isSiteOwner(owner ?? null) && Boolean(owner?.handle)
}

// Me, as a condition on the users table, when my space has moved out to /@handle
function movedSiteOwner(): SQL {
  return mode === 'off'
    ? sql`1 = 0`
    : and(siteOwners(), sql`${users.handle} is not null`)!
}

// The user whose space /@handle is, as a condition: a traveller's, or mine once it has moved off the root
export function spaceAt(handle: string): SQL {
  return and(eq(users.handle, handle), or(openSpaces(), movedSiteOwner()))!
}

// Whether this site is one person's or has room for several. With room for several a space says whose it is, mine
// included, wherever it lives
export function sharesSite() {
  return mode !== 'off'
}

// Whether someone signed out could get anywhere by signing in to start a space
export function spacesOffered() {
  return mode === 'request' || mode === 'open'
}

// Handing out spaces and answering for them is mine, and only while there are spaces at all
export function canManageTravellers(user: Viewer): user is Actor {
  return mode !== 'off' && isSiteOwner(user)
}

// The site's own half of the admin: the travellers, the outbox, the mode in force and my own handle. Mine, and only
// while there are spaces. With them off, the outbox and view-as stay in my one admin, the way they always were
export function canRunSite(user: Viewer): user is Actor {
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

// The page for a space's own settings: for everyone who keeps a space, mine included with spaces off, where my space
// is the whole site
export function hasSpaceSettings(user: Viewer): user is Actor {
  return canOwn(user)
}

// ── Signing up ──

// The one row site_settings holds
export const SITE_SETTINGS_ROW = 1

// Whether an email with no account gets a sign-in link that makes one. My switch, and only while there are spaces:
// with them off the site is mine and my guests' alone, whatever the row says
export async function signUpsOpen(db: Querier) {
  if (mode === 'off')
    return false

  const [row] = await db.select({ signUps: siteSettings.signUps }).from(siteSettings).where(eq(siteSettings.id, SITE_SETTINGS_ROW))
  return row?.signUps ?? false
}

export function canSetSignUps(user: Viewer): user is Actor {
  return canRunSite(user)
}

// An account someone made for themselves is mine to remove, and only once it keeps nothing. One with a space open or
// taken away loses that through deleteSpace first, handle typed back and all. A space only asked for holds nothing
export function canRemoveAccount(actor: Viewer, target: Pick<User, 'role' | 'space' | 'signedUpAt'>): actor is Actor {
  return canManageTravellers(actor) && target.role === 'guest' && target.signedUpAt !== null && target.space !== 'active' && target.space !== 'closed'
}

export function accountsRemovableBy(actor: Viewer): SQL {
  return canManageTravellers(actor)
    ? and(spaceHolders(), isNotNull(users.signedUpAt), or(isNull(users.space), eq(users.space, 'requested')))!
    : sql`1 = 0`
}

// Someone signed in asking a space's owner to let them in as a guest, the way the request form does for someone
// signed out. Only while sign-ups are open, which is what leaves people signed in and nobody's guest. Never of their
// own space, one they're already a guest of, or one that's shut
export async function canAskToBeGuest(db: Querier, viewer: Viewer, ownerId: number): Promise<boolean> {
  if (!viewer || viewer.standIn || viewer.id === ownerId || !await signUpsOpen(db))
    return false

  return await isKeeper(db, ownerId) && !await isGuestOf(db, viewer, ownerId)
}

// Who someone is to the site, as their passport says it. An account that signed itself up and is nobody's guest and
// keeps no space is a reader. Everyone else who isn't me is a guest, as they always were
export async function standingOf(db: Querier, user: Pick<User, 'id' | 'role' | 'handle' | 'space' | 'signedUpAt'>): Promise<'owner' | 'guest' | 'reader'> {
  if (isSiteOwner(user))
    return 'owner'

  if (user.signedUpAt === null || isTraveller(user))
    return 'guest'

  const [hosted] = await db.select({ id: guests.id })
    .from(guests)
    .where(and(eq(guests.guestId, user.id), keptByKeeper(guests.ownerId)))
    .limit(1)
  return hosted
    ? 'guest'
    : 'reader'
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

// SPACE_STORAGE_LIMIT, set once at boot: how many bytes a traveller's space may fill unless I've said otherwise for them
export const DEFAULT_STORAGE_LIMIT = 1024 ** 3

let storageAllowance = DEFAULT_STORAGE_LIMIT

export function setStorageAllowance(next: number) {
  storageAllowance = next
}

export function defaultStorageLimit() {
  return storageAllowance
}

// How many bytes the space of whoever owns a trip may fill, null for no limit. Mine has none, it's the site's. A
// traveller's is what I set for them, or the allowance. Every photo on their trips counts, an editor's and a
// co-owner's too, since it's their space the files fill
export function storageLimitOf(owner: Pick<User, 'id' | 'role' | 'storageLimit'>) {
  return isSiteOwner(owner)
    ? null
    : owner.storageLimit ?? storageAllowance
}

// Photo uploads are why the site takes large bodies at all. Someone with trips of their own uploads anywhere they can
// reach. An editor or co-owner gets the large limit for one upload to one trip they add to, named by its space and
// slug on the trip page or by its id on the trip's admin page, and never otherwise: every other form is a few short
// fields, and the hook asks before anything has read the body
export async function takesLargeBodies(db: Querier, user: Viewer, upload?: { space?: string, tripSlug: string } | { tripId: number }) {
  if (canOwn(user))
    return true

  if (!user || !upload)
    return false

  if ('tripId' in upload) {
    return Number.isInteger(upload.tripId) && Boolean((await db.select({ id: trips.id })
      .from(trips)
      .where(and(eq(trips.id, upload.tripId), tripsEditableBy(user))))[0])
  }

  const owners = upload.space === undefined
    ? siteOwners()
    : spaceAt(normalizeHandle(upload.space))
  return Boolean((await db.select({ id: trips.id })
    .from(trips)
    .where(and(
      eq(trips.slug, upload.tripSlug),
      sql`${trips.ownerId} in (select ${users.id} from ${users} where ${owners})`,
      tripsContributableBy(user),
    )))[0])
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

// The kinds of member who may add to a trip, and the one who may also run it as its owner does
const CONTRIBUTORS: MemberKind[] = ['editor', 'coowner']
const RUNNERS: MemberKind[] = ['coowner']

// The trip column names one this viewer is on, as one of these kinds when they're given
function memberOn(tripId: Column, viewer: Viewer, kinds?: MemberKind[]): SQL {
  if (!viewer || viewer.standIn)
    return sql`1 = 0`

  const theirs = kinds
    ? and(eq(tripMembers.userId, viewer.id), inArray(tripMembers.kind, kinds))
    : eq(tripMembers.userId, viewer.id)
  return sql`${tripId} in (select ${tripMembers.tripId} from ${tripMembers} where ${theirs})`
}

async function isMemberAs(db: Querier, viewer: Viewer, tripId: number, kinds: MemberKind[]) {
  const kind = await membershipOf(db, viewer, tripId)
  return kind !== null && kinds.includes(kind)
}

// Who was on a trip and who added what to it are names, and names are for signed-in readers. A visitor sees the trip
// with nobody on it
export function canSeeNames(viewer: Viewer): viewer is Actor {
  return viewer !== null
}

// Who's on a trip is for whoever runs it to say, like its title and visibility
export function membersEditableBy(actor: Viewer) {
  return sql`${tripMembers.tripId} in (select ${trips.id} from ${trips} where ${tripsEditableBy(actor)})`
}

// The memberships on the actor's own trips, for showing a guest out. Those are the ones being their guest gave them.
// Being on a trip the actor only co-owns came from that trip's owner, and stays
export function membersOfOwnTripsOf(actor: Viewer) {
  return sql`${tripMembers.tripId} in (select ${trips.id} from ${trips} where ${tripsOwnedBy(actor)})`
}

// Anyone put on a trip can take themselves off it, without asking its owner
export function membershipsLeavableBy(actor: Viewer) {
  return ownedBy(tripMembers.userId, actor)
}

// Only the trip owner's own guests can be put on a trip, whoever of its runners is doing it. A co-owner picks from the
// owner's guests and never brings in their own. The user column names one of them. Whether the actor runs the trip is
// for the caller to have asked first
export function taggableOn(user: Column, trip: Pick<Trip, 'ownerId'>): SQL {
  return sql`${user} in (select ${guests.guestId} from ${guests} where ${eq(guests.ownerId, trip.ownerId)})`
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

// Takes a visibility column, or a space's setting worked out from its owner's row
function shown(ownerId: Column, visibility: Column | SQL, viewer: Viewer): SQL {
  const level = sql`${visibility}`
  if (!viewer)
    return eq(level, 'public')

  return or(
    eq(level, 'public'),
    keptBy(ownerId, viewer),
    and(eq(level, 'guests'), hostedBy(ownerId, viewer)),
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

// Who a space's owner lets see their home and their Someday list, with the ones they've never set filled in
export async function spaceVisibilityOf(db: Querier, ownerId: number) {
  const [row] = await db.select({ homes: users.homesVisibility, someday: users.somedayVisibility })
    .from(users)
    .where(eq(users.id, ownerId))

  return {
    homes: row?.homes ?? HOMES_UNSET,
    someday: row?.someday ?? SOMEDAY_UNSET,
  }
}

// The same settings as conditions on the users table, filled in the same way
const homesSetting = () => sql`coalesce(${users.homesVisibility}, ${HOMES_UNSET})`
const somedaySetting = () => sql`coalesce(${users.somedayVisibility}, ${SOMEDAY_UNSET})`

// The owner column names someone whose setting shows their rows to this viewer
function spaceShows(ownerId: Column, setting: SQL, viewer: Viewer): SQL {
  return sql`${ownerId} in (select ${users.id} from ${users} where ${shown(users.id, setting, viewer)})`
}

// A Someday place shows to the narrower of its own visibility and its space's setting for the whole list. Every place
// a destination is read goes through one of these two, the follows on /me and the postcards about one included
export async function canReadDestination(db: Querier, viewer: Viewer, destination: Pick<Destination, 'ownerId' | 'visibility'>) {
  const { someday } = await spaceVisibilityOf(db, destination.ownerId)
  return visibleTo(db, viewer, destination.ownerId, narrower(destination.visibility, someday))
}

export function destinationsReadableBy(viewer: Viewer) {
  return and(
    visibleWhere(destinations.ownerId, destinations.visibility, viewer),
    spaceShows(destinations.ownerId, somedaySetting(), viewer),
  )!
}

// A photo can be held back further than its trip, never shown wider. Both of these go next to the trip's own check,
// not in its place. Held back to the owner, it still shows to the trip's co-owners, who may change it, and to whoever
// put it up
export async function canReadPhoto(db: Querier, viewer: Viewer, trip: Pick<Trip, 'id' | 'ownerId'>, photo: Pick<Photo, 'visibility' | 'addedBy'>) {
  if (photo.visibility === null || owns(viewer, photo.addedBy) || await canEditTrip(db, viewer, trip))
    return true

  return photo.visibility === 'guests' && await isGuestOf(db, viewer, trip.ownerId)
}

export function photosReadableBy(viewer: Viewer): SQL {
  const open = isNull(photos.visibility)
  if (!viewer)
    return open

  return or(
    open,
    sql`${photos.tripId} in (select ${trips.id} from ${trips} where ${tripsEditableBy(viewer)})`,
    ownedBy(photos.addedBy, viewer),
    and(eq(photos.visibility, 'guests'), sql`${photos.tripId} in (select ${trips.id} from ${trips} where ${hostedBy(trips.ownerId, viewer)})`),
  )!
}

// Where someone lives, the at home line, and the legs out from there and back, go to whoever their setting says:
// everyone, their guests, or only them. Unset is their guests
export async function canSeeHomesOf(db: Querier, viewer: Viewer, ownerId: number) {
  const { homes } = await spaceVisibilityOf(db, ownerId)
  return visibleTo(db, viewer, ownerId, homes)
}

export function homesReadableBy(viewer: Viewer) {
  return and(keptByKeeper(homes.ownerId), spaceShows(homes.ownerId, homesSetting(), viewer))!
}

// ── The way out and back ──

// A leg out or back with either end this close to home touches it. That's an hour or so on the motorway, enough to
// cover the drive to the airport most people fly from, so the airport a trip took off from is dropped with the drive
export const NEAR_HOME_KM = 100

type ChainLeg = Pick<Leg, 'id' | 'tripId' | 'segment' | 'position' | 'fromLat' | 'fromLng' | 'toLat' | 'toLng'>
type LegTrip = Pick<Trip, 'id' | 'ownerId' | 'startDate' | 'endDate'>

// The legs of one trip that touch home: the first of the way out, the last of the way back, and any out, back or day
// leg with an end near one of these homes. A day trip's steps start and end wherever I put them, so one can set out
// from my own door. Every other leg shows how the trip began and ended, and how its days went, without saying where from
export function legsTouchingHome(tripLegs: readonly ChainLeg[], near: readonly LatLng[]): Set<number> {
  const touching = new Set<number>()
  const nearHome = (leg: ChainLeg) => [
    { lat: leg.fromLat, lng: leg.fromLng },
    { lat: leg.toLat, lng: leg.toLng },
  ].some(end => near.some(home => km(end, home) <= NEAR_HOME_KM))

  for (const segment of ['out', 'back'] as const) {
    const chain = tripLegs.filter(leg => leg.segment === segment).toSorted((a, b) => a.position - b.position)
    if (!chain.length)
      continue

    touching.add(segment === 'out'
      ? chain[0].id
      : chain.at(-1)!.id)

    for (const leg of chain) {
      if (nearHome(leg))
        touching.add(leg.id)
    }
  }

  for (const leg of tripLegs) {
    if (leg.segment === 'day' && nearHome(leg))
      touching.add(leg.id)
  }

  return touching
}

// Where the trip's owner lived when it set off and when it ended, at full precision, since this never leaves the server
async function homesOnTrip(db: Querier, trip: LegTrip): Promise<LatLng[]> {
  const moves = await db.select({ lat: homes.lat, lng: homes.lng, since: homes.since })
    .from(homes)
    .where(eq(homes.ownerId, trip.ownerId))
    .orderBy(desc(homes.since), desc(homes.id))

  return [trip.startDate, trip.endDate ?? trip.startDate].flatMap((day) => {
    const home = moves.find(move => move.since <= day)
    return home && home.lat !== null && home.lng !== null
      ? [
          { lat: home.lat, lng: home.lng },
        ]
      : []
  })
}

// The out, back and day legs this viewer may not have, of one trip. Nothing is hidden from whoever may see the home. For
// anyone else, a leg that touches home would give it away by its name, its ends, its path or the road it bends through,
// so it never reaches them in any form, and nothing they write may change it
export async function legsHiddenFrom(db: Querier, viewer: Viewer, trip: LegTrip, tripLegs: readonly ChainLeg[]): Promise<Set<number>> {
  if (!tripLegs.some(leg => leg.segment !== 'arrive') || await canSeeHomesOf(db, viewer, trip.ownerId))
    return new Set()

  return legsTouchingHome(tripLegs, await homesOnTrip(db, trip))
}

// The legs of these trips this viewer may have, in the order they came
export async function legsShownTo<L extends ChainLeg>(db: Querier, viewer: Viewer, tripList: readonly LegTrip[], tripLegs: readonly L[]): Promise<L[]> {
  const hidden = new Set<number>()
  for (const trip of tripList) {
    for (const id of await legsHiddenFrom(db, viewer, trip, tripLegs.filter(leg => leg.tripId === trip.id)))
      hidden.add(id)
  }

  return tripLegs.filter(leg => !hidden.has(leg.id))
}

// The legs of a trip that a write by this actor has to leave exactly as they are
export async function legsHiddenIn(db: Querier, actor: Viewer, tripId: number): Promise<Set<number>> {
  const [trip] = await db.select({
    id: trips.id,
    ownerId: trips.ownerId,
    startDate: trips.startDate,
    endDate: trips.endDate,
  })
    .from(trips)
    .where(eq(trips.id, tripId))
  if (!trip)
    return new Set()

  const tripLegs = await db.select({
    id: legs.id,
    tripId: legs.tripId,
    segment: legs.segment,
    position: legs.position,
    fromLat: legs.fromLat,
    fromLng: legs.fromLng,
    toLat: legs.toLat,
    toLng: legs.toLng,
  }).from(legs).where(eq(legs.tripId, tripId))
  return legsHiddenFrom(db, actor, trip, tripLegs)
}

// ── Writing ──

// The trip's own row: its title, slug, dates, look and visibility, and who's on it. Its owner's, and its co-owners',
// who run the trip with them and change whatever is on it. A co-owner on a trip whose owner's space is shut runs
// nothing. Adding to a trip is canContributeTo
export async function canEditTrip(db: Querier, actor: Viewer, trip: Pick<Trip, 'id' | 'ownerId'>) {
  if (keeps(actor, trip.ownerId))
    return true

  return await isMemberAs(db, actor, trip.id, RUNNERS) && await isKeeper(db, trip.ownerId)
}

export function tripsEditableBy(actor: Viewer) {
  return or(keptBy(trips.ownerId, actor), and(memberOn(trips.id, actor, RUNNERS), keptByKeeper(trips.ownerId)))!
}

// The actor's own trips, the ones in their space. A trip a co-owner runs with someone stays in that someone's space:
// it's never in the co-owner's lists, never planned from their Someday places, and never reached by slug through their
// API key, since a slug only names a trip inside its owner's space
export function tripsOwnedBy(actor: Viewer) {
  return keptBy(trips.ownerId, actor)
}

// Adding stops, legs, day trips, pins, entries and photos to a trip, and changing them: its owner and anyone it names
// as an editor. Everything hung off a trip asks this, through editableTripIds, and nothing else lets an editor in
// An editor on a trip whose owner's space is shut adds nothing to it
export async function canContributeTo(db: Querier, actor: Viewer, trip: Pick<Trip, 'id' | 'ownerId'>) {
  if (keeps(actor, trip.ownerId))
    return true

  return await isMemberAs(db, actor, trip.id, CONTRIBUTORS) && await isKeeper(db, trip.ownerId)
}

export function tripsContributableBy(actor: Viewer) {
  return or(keptBy(trips.ownerId, actor), and(memberOn(trips.id, actor, CONTRIBUTORS), keptByKeeper(trips.ownerId)))!
}

// What an editor wrote or put up is theirs to change. Everyone else's on the trip, the owner's above all, isn't: an
// editor adds to the trip and never rewrites it. Asked once for a trip, then of each entry and photo on it
export async function canEditAdditions(db: Querier, actor: Viewer, trip: Pick<Trip, 'id' | 'ownerId'>): Promise<(row: { addedBy: number | null }) => boolean> {
  if (await canEditTrip(db, actor, trip))
    return () => true

  if (!await canContributeTo(db, actor, trip))
    return () => false

  return row => owns(actor, row.addedBy)
}

// Deleting a trip is for whoever runs it, its co-owners too, and never an editor. Asked before the photo files go,
// which can't come back
export function canDeleteTrip(db: Querier, actor: Viewer, trip: Pick<Trip, 'id' | 'ownerId'>) {
  return canEditTrip(db, actor, trip)
}

export function tripsDeletableBy(actor: Viewer) {
  return tripsEditableBy(actor)
}

function editableTripIds(actor: Viewer): SQL {
  return sql`select ${trips.id} from ${trips} where ${tripsContributableBy(actor)}`
}

// An entry or photo on a trip this actor adds to, that's either a trip they run or their own addition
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
