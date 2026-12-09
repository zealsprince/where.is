import type { Db } from './db/client.ts'
import type { Actor } from './policy.ts'
import { asc, inArray } from 'drizzle-orm'
import { groupBy } from '#lib/group.ts'
import { dayTripPins, dayTrips, destinations, homes, journalEntries, legs, photos, stops, trips } from './db/schema.ts'
import { canUseAdmin, destinationsEditableBy, homesEditableBy, tripsEditableBy } from './policy.ts'

type Querier = Pick<Db, 'select'>

// Everything kept in this actor's own space, as one JSON document. A trip, its stops and its entries carry the same
// fields a draft in drafts/ does, with what a draft has no room for alongside: legs, day trips and their pins, and the
// photos' records. Ids are kept only so an entry, a photo or a leg can say which stop it belongs to. The photo files
// themselves aren't in it
export async function spaceExport(db: Querier, actor: Actor) {
  if (!canUseAdmin(actor))
    return undefined

  const kept = await db.select().from(trips).where(tripsEditableBy(actor)).orderBy(asc(trips.startDate), asc(trips.id))
  const tripIds = kept.map(trip => trip.id)

  // Only children of the trips above, which the policy already picked
  const of = async <Row extends { tripId: number }>(rows: (ids: number[]) => Promise<Row[]>) => tripIds.length
    ? groupBy(await rows(tripIds), row => row.tripId)
    : new Map<number, Row[]>()

  const stopsOf = await of(ids => db.select().from(stops).where(inArray(stops.tripId, ids)).orderBy(asc(stops.position)))
  const legsOf = await of(ids => db.select().from(legs).where(inArray(legs.tripId, ids)).orderBy(asc(legs.segment), asc(legs.position)))
  const entriesOf = await of(ids => db.select().from(journalEntries).where(inArray(journalEntries.tripId, ids)).orderBy(asc(journalEntries.date), asc(journalEntries.id)))
  const photosOf = await of(ids => db.select().from(photos).where(inArray(photos.tripId, ids)).orderBy(asc(photos.position)))

  const stopIds = [
    ...stopsOf.values(),
  ].flat().map(stop => stop.id)
  const days = stopIds.length
    ? await db.select().from(dayTrips).where(inArray(dayTrips.stopId, stopIds)).orderBy(asc(dayTrips.position))
    : []
  const pins = days.length
    ? await db.select().from(dayTripPins).where(inArray(dayTripPins.dayTripId, days.map(day => day.id))).orderBy(asc(dayTripPins.position))
    : []
  const daysOf = groupBy(days, day => day.stopId)
  const pinsOf = groupBy(pins, pin => pin.dayTripId)

  const slugOf = new Map(kept.map(trip => [trip.id, trip.slug]))

  return {
    exportedAt: new Date().toISOString(),
    space: actor.handle
      ? `@${actor.handle}`
      : null,
    trips: kept.map(trip => ({
      slug: trip.slug,
      title: trip.title,
      summary: trip.summary,
      startDate: trip.startDate,
      endDate: trip.endDate,
      visibility: trip.visibility,
      mode: trip.mode,
      ink: trip.ink,
      stamp: trip.stamp,
      createdAt: trip.createdAt,
      updatedAt: trip.updatedAt,
      stops: (stopsOf.get(trip.id) ?? []).map(stop => ({
        id: stop.id,
        name: stop.name,
        country: stop.country,
        lat: stop.lat,
        lng: stop.lng,
        arriveOn: stop.arriveOn,
        departOn: stop.departOn,
        arrivedBy: stop.arrivedBy,
        base: stop.base,
        stopover: stop.stopover,
        note: stop.note,
        dayTrips: (daysOf.get(stop.id) ?? []).map(day => ({
          title: day.title,
          date: day.date,
          note: day.note,
          mode: day.mode,
          path: day.path,
          pins: (pinsOf.get(day.id) ?? []).map(pin => ({
            name: pin.name,
            lat: pin.lat,
            lng: pin.lng,
            note: pin.note,
          })),
        })),
      })),
      legs: (legsOf.get(trip.id) ?? []).map(leg => ({
        segment: leg.segment,
        stopId: leg.stopId,
        fromName: leg.fromName,
        fromLat: leg.fromLat,
        fromLng: leg.fromLng,
        toName: leg.toName,
        toLat: leg.toLat,
        toLng: leg.toLng,
        mode: leg.mode,
        date: leg.date,
        label: leg.label,
        via: leg.via,
        path: leg.path,
        recorded: leg.recorded,
        ascent: leg.ascent,
      })),
      entries: (entriesOf.get(trip.id) ?? []).map(entry => ({
        id: entry.id,
        date: entry.date,
        title: entry.title,
        body: entry.body,
        stopId: entry.stopId,
        createdAt: entry.createdAt,
        updatedAt: entry.updatedAt,
      })),
      photos: (photosOf.get(trip.id) ?? []).map(photo => ({
        id: photo.id,
        caption: photo.caption,
        stopId: photo.stopId,
        entryId: photo.entryId,
        width: photo.width,
        height: photo.height,
        takenAt: photo.takenAt,
        visibility: photo.visibility,
        hdr: photo.hdr,
        exif: photo.exif,
        createdAt: photo.createdAt,
      })),
    })),
    someday: (await db.select().from(destinations).where(destinationsEditableBy(actor)).orderBy(asc(destinations.name))).map(place => ({
      name: place.name,
      country: place.country,
      lat: place.lat,
      lng: place.lng,
      note: place.note,
      visibility: place.visibility,
      trip: place.tripId === null
        ? null
        : slugOf.get(place.tripId) ?? null,
    })),
    homes: (await db.select().from(homes).where(homesEditableBy(actor)).orderBy(asc(homes.since))).map(home => ({
      name: home.name,
      country: home.country,
      lat: home.lat,
      lng: home.lng,
      since: home.since,
    })),
  }
}
