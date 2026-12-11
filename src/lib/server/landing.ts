import type { SQL, SQLWrapper } from 'drizzle-orm'
import type { Db } from './db/client.ts'
import type { Viewer } from './policy.ts'
import { and, asc, count, desc, eq, gte, inArray, lt, lte, not, or, sql } from 'drizzle-orm'
import { groupBy } from '../group.ts'
import { byPhase, tripPhase } from '../itinerary.ts'
import { PILE } from '../photos.ts'
import { simplify } from '../simplify.ts'
import { spaceName } from '../spaces.ts'
import { journalEntries, photos, stops, trips, users } from './db/schema.ts'
import { homeOn } from './homes.ts'
import { drawableLeg, legsOf } from './legs.ts'
import { canSeeHomesOf, openSpaces, photosReadableBy, siteOwners, tripsReadableBy } from './policy.ts'
import { spaceParamsFor } from './spaces.ts'
import { whereabouts } from './whereabouts.ts'

// The site's own front page once my space has moved to /@handle: what's new across every space, who keeps one, and a
// map of it all. Every row in here comes through the policy's readable conditions and nothing else, so a reader sees
// on the landing exactly what they'd see by visiting each space in turn

type Querier = Pick<Db, 'select'>

// Items on one page of the feed, give or take a burst of photos that straddles the edge
export const FEED_PAGE = 12

const EXCERPT = 180

// The home map is zoomed out the same way, and a thousandth of a degree is about all it can show
const MAP_DETAIL = 0.001

// A day the way the database writes them, for the older link. Anything else is ignored
const DAY = /^\d{4}-\d{2}-\d{2}$/

export function feedCursor(value: string | null) {
  return value && DAY.test(value)
    ? value
    : null
}

// Whose a row is, as the landing says it: the name or handle, and the [[space]] part of a link into their space
async function spacesOf(db: Querier, ownerIds: number[]) {
  const ids = [
    ...new Set(ownerIds),
  ]
  const rows = ids.length
    ? await db.select({ id: users.id, name: users.name, handle: users.handle }).from(users).where(inArray(users.id, ids))
    : []
  const paramOf = await spaceParamsFor(db, ids)
  const byId = new Map(rows.map(row => [
    row.id,
    {
      name: row.handle
        ? spaceName({ handle: row.handle, name: row.name })
        : row.name ?? '',
      space: paramOf(row.id),
    },
  ]))

  return (ownerId: number) => byId.get(ownerId) ?? { name: '', space: undefined }
}

// Markdown down to a line of plain text. It's shown as text, never as HTML, so all this has to do is read well
function excerpt(body: string) {
  const plain = body
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/<[^>]+>/g, '')
    .replace(/[#>*_`~|]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
  if (plain.length <= EXCERPT)
    return plain

  const cut = plain.slice(0, EXCERPT)
  return `${cut.slice(0, cut.lastIndexOf(' ') > EXCERPT / 2
    ? cut.lastIndexOf(' ')
    : EXCERPT)}...`
}

interface PhotoRow {
  id: number
  tripId: number
  caption: string | null
  addedBy: number | null
  at: string
}

// The day a photo is from: when it was taken, else the day of the entry it sits in, else the day its trip began
const photoDay = sql<string>`substr(coalesce(${photos.takenAt}, ${journalEntries.date}, ${trips.startDate}), 1, 10)`

// Within one day the feed reads backwards too: the photos, what was written, and the setting off under them
const ORDER = { photos: 0, entry: 1, trip: 2 }

// One trip's photos from one person on one day are one item
function batches(rows: PhotoRow[]) {
  return [
    ...groupBy(rows, row => `${row.tripId}:${row.addedBy ?? ''}:${row.at}`).values(),
  ]
}

// One page of the feed, latest first by the day things happened, from before the cursor when there is one. A trip
// counts on the day it began and an entry on its own date, so what I put in years late sits where it belongs and a
// trip that hasn't begun isn't news yet. A page is whole days: as many of the latest as it takes to reach FEED_PAGE
// items, so two things from one day are never split and nothing falls between two pages
export async function landingFeed(db: Querier, viewer: Viewer, today: string, before: string | null) {
  const readable = tripsReadableBy(viewer)
  const seen = and(readable, photosReadableBy(viewer))
  const upTo = (day: SQLWrapper) => before
    ? lt(day, before)
    : lte(day, today)

  // The latest days each kind has something on. The page's oldest day is somewhere in the first FEED_PAGE of them
  const days = (await Promise.all([
    db.select({ day: trips.startDate })
      .from(trips)
      .where(and(readable, upTo(trips.startDate)))
      .orderBy(desc(trips.startDate))
      .limit(FEED_PAGE),
    db.select({ day: journalEntries.date })
      .from(journalEntries)
      .innerJoin(trips, eq(trips.id, journalEntries.tripId))
      .where(and(readable, upTo(journalEntries.date)))
      .orderBy(desc(journalEntries.date))
      .limit(FEED_PAGE),
    db.select({ day: photoDay })
      .from(photos)
      .innerJoin(trips, eq(trips.id, photos.tripId))
      .leftJoin(journalEntries, eq(journalEntries.id, photos.entryId))
      .where(and(seen, upTo(photoDay)))
      .groupBy(photos.tripId, photos.addedBy, photoDay)
      .orderBy(desc(photoDay))
      .limit(FEED_PAGE),
  ])).flat().map(row => row.day!).sort().reverse()
  const edge = days[FEED_PAGE - 1] ?? days.at(-1) ?? null
  if (edge === null)
    return { items: [], older: null }

  const within = (day: SQLWrapper) => and(upTo(day), gte(day, edge))

  const shownTrips = await db.select({
    id: trips.id,
    slug: trips.slug,
    title: trips.title,
    startDate: trips.startDate,
    endDate: trips.endDate,
    ownerId: trips.ownerId,
    ink: trips.ink,
    stamp: trips.stamp,
    mode: trips.mode,
  })
    .from(trips)
    .where(and(readable, within(trips.startDate)))

  const shownEntries = await db.select({
    id: journalEntries.id,
    title: journalEntries.title,
    body: journalEntries.body,
    date: journalEntries.date,
    stopId: journalEntries.stopId,
    tripId: journalEntries.tripId,
  })
    .from(journalEntries)
    .innerJoin(trips, eq(trips.id, journalEntries.tripId))
    .where(and(readable, within(journalEntries.date)))

  const photoRows: PhotoRow[] = await db.select({
    id: photos.id,
    tripId: photos.tripId,
    caption: photos.caption,
    addedBy: photos.addedBy,
    at: photoDay,
  })
    .from(photos)
    .innerJoin(trips, eq(trips.id, photos.tripId))
    .leftJoin(journalEntries, eq(journalEntries.id, photos.entryId))
    .where(and(seen, within(photoDay)))
    .orderBy(asc(photos.position), asc(photos.id))
  const shownBatches = batches(photoRows)

  // Anything at all from before this page's oldest day means there's a page after it
  const earlier = (await Promise.all([
    db.select({ id: trips.id })
      .from(trips)
      .where(and(readable, lt(trips.startDate, edge)))
      .limit(1),
    db.select({ id: journalEntries.id })
      .from(journalEntries)
      .innerJoin(trips, eq(trips.id, journalEntries.tripId))
      .where(and(readable, lt(journalEntries.date, edge)))
      .limit(1),
    db.select({ id: photos.id })
      .from(photos)
      .innerJoin(trips, eq(trips.id, photos.tripId))
      .leftJoin(journalEntries, eq(journalEntries.id, photos.entryId))
      .where(and(seen, lt(photoDay, edge)))
      .limit(1),
  ])).flat()

  // The trips the entries and photos belong to, for their titles and slugs. All of them passed the same condition
  const tripIds = [
    ...new Set([
      ...shownEntries,
      ...shownBatches.map(batch => batch[0]),
    ].map(row => row.tripId)),
  ]
  const parents = tripIds.length
    ? await db.select({
        id: trips.id,
        slug: trips.slug,
        title: trips.title,
        ownerId: trips.ownerId,
      }).from(trips).where(inArray(trips.id, tripIds))
    : []
  const parentOf = new Map(parents.map(trip => [trip.id, trip]))
  const whose = await spacesOf(db, [
    ...shownTrips.map(trip => trip.ownerId),
    ...parents.map(trip => trip.ownerId),
  ])
  const tripRef = (tripId: number) => {
    const trip = parentOf.get(tripId)!
    return {
      ...whose(trip.ownerId),
      trip: { slug: trip.slug, title: trip.title },
    }
  }

  // The countries each new trip has been to so far, for the stamps on its card
  const tripStops = shownTrips.length
    ? await db.select({ tripId: stops.tripId, country: stops.country })
        .from(stops)
        .where(inArray(stops.tripId, shownTrips.map(trip => trip.id)))
        .orderBy(asc(stops.position))
    : []
  const countriesOf = (tripId: number) => [
    ...new Set(tripStops.flatMap(stop => stop.tripId === tripId && stop.country
      ? [stop.country]
      : [])),
  ].slice(0, 3)

  const items = [
    ...shownTrips.map(trip => ({
      kind: 'trip' as const,
      key: `trip-${trip.id}`,
      at: trip.startDate!,
      ...whose(trip.ownerId),
      trip: {
        id: trip.id,
        slug: trip.slug,
        title: trip.title,
        startDate: trip.startDate,
        endDate: trip.endDate,
        ink: trip.ink,
        stamp: trip.stamp,
        mode: trip.mode,
        countries: countriesOf(trip.id),
      },
    })),
    ...shownEntries.map(entry => ({
      kind: 'entry' as const,
      key: `entry-${entry.id}`,
      at: entry.date,
      ...tripRef(entry.tripId),
      entry: {
        title: entry.title,
        excerpt: excerpt(entry.body),
        date: entry.date,
        stopId: entry.stopId,
      },
    })),
    ...shownBatches.map(batch => ({
      kind: 'photos' as const,
      key: `photos-${batch[0].id}`,
      at: batch[0].at,
      ...tripRef(batch[0].tripId),
      count: batch.length,
      photos: batch.slice(0, PILE).map(photo => ({ id: photo.id, caption: photo.caption })),
    })),
  ].sort((x, y) => y.at.localeCompare(x.at) || ORDER[x.kind] - ORDER[y.kind] || x.key.localeCompare(y.key))

  return {
    items,
    // Where the next page starts, or null when this one went all the way back
    older: earlier.length
      ? edge
      : null,
  }
}

// Everyone with a space a reader could visit: mine, now it has a handle, and each open traveller's
function spaceKeepers(): SQL {
  return or(siteOwners(), openSpaces())!
}

// Where someone is, worked out for this reader the way their own space works it out, through whereabouts()
async function whereaboutsFor(db: Db, viewer: Viewer, ownerId: number, day: string) {
  const visible = and(eq(trips.ownerId, ownerId), tripsReadableBy(viewer))!
  const listed = await db.select({
    id: trips.id,
    slug: trips.slug,
    title: trips.title,
    startDate: trips.startDate,
    endDate: trips.endDate,
  })
    .from(trips)
    .where(visible)
    .orderBy(desc(trips.startDate))
  const legs = listed.length
    ? await db.select({
        tripId: stops.tripId,
        name: stops.name,
        country: stops.country,
        arriveOn: stops.arriveOn,
        departOn: stops.departOn,
      })
        .from(stops)
        .where(inArray(stops.tripId, listed.map(trip => trip.id)))
        .orderBy(asc(stops.position))
    : []
  const legsByTrip = groupBy(legs, leg => leg.tripId)
  const stopsOf = (trip: { id: number }) => legsByTrip.get(trip.id) ?? []

  // A trip this reader can't see still decides whether "at home" would be true
  const hidden = await db.select({ id: trips.id, startDate: trips.startDate, endDate: trips.endDate })
    .from(trips)
    .where(and(eq(trips.ownerId, ownerId), not(visible)))
  const hiddenStops = hidden.length
    ? await db.select({ tripId: stops.tripId, arriveOn: stops.arriveOn, departOn: stops.departOn })
        .from(stops)
        .where(inArray(stops.tripId, hidden.map(trip => trip.id)))
    : []

  const found = whereabouts({
    phases: byPhase(listed, day, stopsOf),
    stopsOf,
    seesHome: await canSeeHomesOf(db, viewer, ownerId),
    hiddenUnderway: hidden.some(trip => tripPhase(trip, day, hiddenStops.filter(stop => stop.tripId === trip.id)) === 'now'),
    home: await homeOn(db, ownerId, day),
    day,
  })

  // The landing names the place and nothing finer. The coordinates of a home stay on its owner's own map
  return found && {
    state: found.state,
    place: found.place,
    trip: found.trip,
    next: found.next,
    home: found.home && { name: found.home.name, country: found.home.country },
  }
}

// Who keeps a space here, each with how many of their trips this reader may see and where they are, as far as the
// reader may know it. The busiest first, then by name
export async function landingTravellers(db: Db, viewer: Viewer, day: string) {
  const keepers = await db.select({ id: users.id, name: users.name, handle: users.handle })
    .from(users)
    .where(spaceKeepers())
  const ids = keepers.map(keeper => keeper.id)

  const counts = new Map(ids.length
    ? (await db.select({
        ownerId: trips.ownerId,
        total: count(),
      })
        .from(trips)
        .where(and(inArray(trips.ownerId, ids), tripsReadableBy(viewer)))
        .groupBy(trips.ownerId))
        .map(row => [row.ownerId, row.total])
    : [])
  const paramOf = await spaceParamsFor(db, ids)

  const travellers = await Promise.all(keepers.map(async keeper => ({
    id: keeper.id,
    handle: keeper.handle,
    name: keeper.handle
      ? spaceName({ handle: keeper.handle, name: keeper.name })
      : keeper.name ?? '',
    space: paramOf(keeper.id),
    trips: counts.get(keeper.id) ?? 0,
    whereabouts: await whereaboutsFor(db, viewer, keeper.id, day),
  })))

  return travellers.sort((x, y) => y.trips - x.trips || x.name.localeCompare(y.name))
}

// Every trip this reader may see, in every space, with its stops for the map. Only the legs between stops: the ones
// out from home and back say where someone lives, and the landing has no business with that
export async function landingMap(db: Db, viewer: Viewer) {
  const readable = tripsReadableBy(viewer)
  const listed = await db.select({
    id: trips.id,
    slug: trips.slug,
    title: trips.title,
    ownerId: trips.ownerId,
    ink: trips.ink,
    stamp: trips.stamp,
    mode: trips.mode,
  })
    .from(trips)
    .where(readable)
    .orderBy(desc(trips.startDate))
  const pins = listed.length
    ? await db.select({
        id: stops.id,
        tripId: stops.tripId,
        name: stops.name,
        lat: stops.lat,
        lng: stops.lng,
        position: stops.position,
        arrivedBy: stops.arrivedBy,
        base: stops.base,
        stopover: stops.stopover,
      })
        .from(stops)
        .where(inArray(stops.tripId, listed.map(trip => trip.id)))
        .orderBy(asc(stops.position))
    : []
  const pinsByTrip = groupBy(pins, pin => pin.tripId)
  const paramOf = await spaceParamsFor(db, listed.map(trip => trip.ownerId))

  return {
    trips: listed.map(trip => ({
      id: trip.id,
      slug: trip.slug,
      title: trip.title,
      ink: trip.ink,
      stamp: trip.stamp,
      mode: trip.mode,
      space: paramOf(trip.ownerId),
      stops: pinsByTrip.get(trip.id) ?? [],
    })),
    legs: (await legsOf(db, listed.map(trip => trip.id)))
      .filter(leg => leg.segment === 'arrive')
      .map(leg => drawableLeg(leg.path
        ? {
            ...leg,
            path: simplify(leg.path, MAP_DETAIL),
          }
        : leg)),
  }
}
