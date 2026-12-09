import type { Db } from './client.ts'
import type { NewJournalEntry, NewStop, NewTrip } from './schema.ts'
import { dayTripPins, dayTrips, journalEntries, stops, trips } from './schema.ts'

const trip: Omit<NewTrip, 'ownerId'> = {
  slug: 'portugal-2026',
  title: 'Down the coast of Portugal',
  summary: 'A week by train from Porto to Lisbon, with a stop in Coimbra on the way.',
  startDate: '2026-05-08',
  endDate: '2026-05-16',
  visibility: 'public',
}

const tripStops: Omit<NewStop, 'tripId'>[] = [
  {
    position: 1,
    name: 'Porto',
    country: 'Portugal',
    lat: 41.1579,
    lng: -8.6291,
    arriveOn: '2026-05-08',
    departOn: '2026-05-11',
    note: 'Francesinha, port lodges in Gaia, and the Dom Luís I bridge at sunset.',
  },
  {
    position: 2,
    name: 'Coimbra',
    country: 'Portugal',
    lat: 40.2033,
    lng: -8.4103,
    arriveOn: '2026-05-11',
    departOn: '2026-05-13',
    note: 'The old university library and a fado night.',
  },
  {
    position: 3,
    name: 'Lisbon',
    country: 'Portugal',
    lat: 38.7223,
    lng: -9.1393,
    arriveOn: '2026-05-13',
    departOn: '2026-05-16',
    note: 'Tram 28, pastéis de nata in Belém, and a day trip out to Sintra.',
  },
]

const entries: (Omit<NewJournalEntry, 'tripId' | 'stopId'> & { stop?: string })[] = [
  {
    stop: 'Porto',
    date: '2026-05-09',
    title: 'Up and down the hills',
    body: 'Walked from Ribeira up to the cathedral and back down to the river. My legs knew about it by lunch.',
  },
  {
    date: '2026-05-13',
    body: 'Two hours on the train to Lisbon, mostly looking out the window.\n\n- coffee in the dining car\n- a nap\n- the Tagus coming into view',
  },
]

const sintra = {
  stop: 'Lisbon',
  title: 'Out to Sintra',
  date: '2026-05-15',
  note: 'Train out to the palaces in the hills, then on to the cliffs at the western edge of Europe.',
  pins: [
    { name: 'Sintra', lat: 38.7971, lng: -9.3904 },
    { name: 'Cabo da Roca', lat: 38.7804, lng: -9.4989 },
  ],
}

export async function seed(db: Db, ownerId: number) {
  await db.transaction(async (tx) => {
    if ((await tx.select({ id: trips.id }).from(trips).limit(1))[0])
      return

    const { id } = (await tx.insert(trips).values({ ...trip, ownerId }).returning({ id: trips.id }))[0]
    const inserted = await tx.insert(stops)
      .values(tripStops.map(stop => ({ ...stop, tripId: id })))
      .returning({ id: stops.id, name: stops.name })
    await tx.insert(journalEntries)
      .values(entries.map(({ stop, ...entry }) => ({
        ...entry,
        tripId: id,
        stopId: inserted.find(row => row.name === stop)?.id ?? null,
      })))

    const { stop, pins, ...dayTrip } = sintra
    const { id: dayTripId } = (await tx.insert(dayTrips)
      .values({ ...dayTrip, stopId: inserted.find(row => row.name === stop)!.id, position: 1 })
      .returning({ id: dayTrips.id }))[0]
    await tx.insert(dayTripPins)
      .values(pins.map((pin, index) => ({ ...pin, dayTripId, position: index + 1 })))
  })
}
