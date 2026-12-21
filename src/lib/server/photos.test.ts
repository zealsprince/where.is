import type { MessageKey } from '#lib/i18n/index.ts'
import type { Db } from './db/client.ts'
import type { User } from './db/schema.ts'
import { Buffer } from 'node:buffer'
import { existsSync, mkdtempSync, readdirSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { eq, isNull } from 'drizzle-orm'
import sharp from 'sharp'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { photos, trips } from './db/schema.ts'
import { testDb, testGuest, testOwner } from './db/testing.ts'
import { addPhoto, assignEntryPhotos, deletePhoto, deleteTripPhotos, movePhoto, photoInTrip, photoKey, photosForTrip, photoType, placePhotos, processImage, replacePhoto, updatePhoto, weighPhotos } from './photos.ts'
import { createLocalStorage } from './storage/client.ts'
import { addJournalEntry, addStop, createTrip, deleteJournalEntry, ValidationError } from './trips.ts'

let db: Db
let owner: User
let root: string
let tripId: number

beforeEach(async () => {
  db = await testDb()
  owner = await testOwner(db)
  root = mkdtempSync(join(tmpdir(), 'photos-'))
  tripId = (await createTrip(db, owner, { title: 'Portugal', startDate: '2026-05-01' })).id
})

afterEach(() => {
  rmSync(root, { recursive: true, force: true })
})

function jpeg(width: number, height: number) {
  return sharp({
    create: {
      width,
      height,
      channels: 3,
      background: '#4a7',
    },
  })
    // sharp writes its own orientation tag, so it has to go through withMetadata rather than the EXIF block
    .withMetadata({ orientation: 6 })
    .withExifMerge({
      IFD2: { DateTimeOriginal: '2026:05:03 14:22:10' },
    })
    .jpeg()
    .toBuffer()
}

// What a phone writes: maker and model, lens, how it was set, where it was and the offset of its clock
function shot() {
  return sharp({
    create: {
      width: 400,
      height: 300,
      channels: 3,
      background: '#47a',
    },
  })
    .withExif({
      IFD0: { Make: 'Apple', Model: 'iPhone 15 Pro' },
      IFD2: {
        DateTimeOriginal: '2026:05:03 14:22:10',
        OffsetTimeOriginal: '+01:00',
        LensModel: 'iPhone 15 Pro back camera 6.765mm f/1.78',
        FNumber: '178/100',
        ExposureTime: '1/120',
        ISOSpeedRatings: '50',
        FocalLength: '6765/1000',
        FocalLengthIn35mmFilm: '24',
      },
      IFD3: {
        GPSLatitudeRef: 'N',
        GPSLatitude: '41/1 8/1 5856/100',
        GPSLongitudeRef: 'W',
        GPSLongitude: '8/1 36/1 3960/100',
        GPSAltitudeRef: '0',
        GPSAltitude: '85/1',
      },
    })
    .jpeg()
    .toBuffer()
}

function png(size: number) {
  return sharp({
    create: {
      width: size,
      height: size,
      channels: 4,
      background: '#a47',
    },
  }).png().toBuffer()
}

async function expectInvalid(run: () => Promise<unknown>, key: MessageKey) {
  try {
    await run()
  }
  catch (error) {
    expect(error).toBeInstanceOf(ValidationError)
    expect((error as ValidationError).key).toBe(key)
    return
  }
  throw new Error(`expected ${key}`)
}

function files() {
  const dir = join(root, 'photos', String(tripId))
  return existsSync(dir)
    ? readdirSync(dir).sort()
    : []
}

describe('processImage', () => {
  it('makes oriented webp variants without metadata and reads the capture time', async () => {
    const image = await processImage(await jpeg(3000, 2000))
    expect(image.takenAt).toBe('2026-05-03T14:22:10.000Z')
    // Orientation 6 turns the landscape original upright
    expect([image.width, image.height]).toEqual([1600, 2400])
    expect(image.hdr).toBe(false)

    const large = await sharp(image.large).metadata()
    expect(large.format).toBe('webp')
    expect([large.width, large.height]).toEqual([1600, 2400])
    expect(large.exif).toBeUndefined()
    expect(large.orientation).toBeUndefined()

    const thumb = await sharp(image.thumb).metadata()
    expect(thumb.format).toBe('webp')
    expect(Math.max(thumb.width, thumb.height)).toBe(480)
    expect(thumb.exif).toBeUndefined()
  })

  it('reads the camera, its settings, where it was and the file', async () => {
    const buffer = await shot()
    const { exif } = await processImage(buffer)

    expect(exif).toMatchObject({
      make: 'Apple',
      model: 'iPhone 15 Pro',
      lens: 'iPhone 15 Pro back camera 6.765mm f/1.78',
      focalLength: 6.765,
      focalLength35: 24,
      aperture: 1.78,
      iso: 50,
      altitude: 85,
      offset: '+01:00',
      width: 400,
      height: 300,
      format: 'jpeg',
      bytes: buffer.length,
    })
    expect(exif.exposure).toBeCloseTo(1 / 120)
    expect(exif.lat).toBeCloseTo(41.149600, 5)
    expect(exif.lng).toBeCloseTo(-8.611000, 5)
  })

  it('measures an image without EXIF upright and leaves the rest out', async () => {
    expect((await processImage(await png(300))).exif).toEqual({
      width: 300,
      height: 300,
      format: 'png',
      bytes: expect.any(Number),
    })
    // Stored on its side with orientation 6, the 3000 by 2000 original stands 2000 wide
    expect((await processImage(await jpeg(3000, 2000))).exif).toMatchObject({ width: 2000, height: 3000 })
  })

  it('doesn\'t enlarge small images', async () => {
    const image = await processImage(await png(300))
    expect([image.width, image.height]).toEqual([300, 300])
    expect(image.takenAt).toBeNull()
  })

  it('rejects what isn\'t an image', async () => {
    await expectInvalid(() => processImage(Buffer.from('not a photo')), 'errors.photoFailed')
  })

  it('rejects other image formats', async () => {
    const gif = await sharp({
      create: {
        width: 10,
        height: 10,
        channels: 3,
        background: '#000',
      },
    }).gif().toBuffer()
    await expectInvalid(() => processImage(gif), 'errors.photoType')
  })
})

describe('photos', () => {
  const storage = () => createLocalStorage(root)

  async function add(input = {}) {
    return (await addPhoto(db, owner, storage(), tripId, { buffer: await png(300), type: 'image/png', name: 'a.png' }, input))!
  }

  it('weighs photos from before sizes were kept, from the files where they lie', async () => {
    const old = await add()
    const kept = await add()
    const gone = await add()
    const onDisk = (id: number) => ['large', 'thumb'].reduce((total, variant) => total + statSync(join(root, 'photos', String(tripId), `${id}-${variant}.webp`)).size, 0)

    // As the rows stood before the column: nothing on file. One of them has lost a copy since
    await db.update(photos).set({ bytes: null }).where(eq(photos.id, old.id))
    await db.update(photos).set({ bytes: null }).where(eq(photos.id, gone.id))
    rmSync(join(root, 'photos', String(tripId), `${gone.id}-large.webp`))

    // One weighed already keeps its number whatever storage says
    await db.update(photos).set({ bytes: 7 }).where(eq(photos.id, kept.id))

    expect(await weighPhotos(db, storage())).toEqual({ weighed: 1, missing: 1 })
    expect(old.bytes).toBe(onDisk(old.id))
    expect((await db.select().from(photos).where(eq(photos.id, old.id)))[0].bytes).toBe(old.bytes)
    expect((await db.select().from(photos).where(eq(photos.id, kept.id)))[0].bytes).toBe(7)
    expect(await db.select({ id: photos.id }).from(photos).where(isNull(photos.bytes))).toEqual([
      { id: gone.id },
    ])

    // Nothing left that it can weigh, so a second pass changes nothing
    expect(await weighPhotos(db, storage())).toEqual({ weighed: 0, missing: 1 })
  })

  it('knows a photo only on its own trip', async () => {
    const photo = await add()
    const other = await createTrip(db, owner, { title: 'Elsewhere', startDate: '2026-06-01' })

    expect(await photoInTrip(db, photo.id, tripId)).toBe(true)
    expect(await photoInTrip(db, photo.id, other.id)).toBe(false)
    expect(await photoInTrip(db, photo.id + 1, tripId)).toBe(false)
  })

  it('adds a row and two files, then deletes both', async () => {
    const photo = await add()
    expect(photo.position).toBe(1)
    expect(files()).toEqual([`${photo.id}-large.webp`, `${photo.id}-thumb.webp`])
    expect(await db.select().from(photos)).toHaveLength(1)

    expect(await deletePhoto(db, owner, storage(), photo.id)).toBe(true)
    expect(files()).toEqual([])
    expect(await db.select().from(photos)).toHaveLength(0)
    expect(await deletePhoto(db, owner, storage(), photo.id)).toBe(false)
  })

  it('leaves nothing behind when the file isn\'t an image', async () => {
    await expectInvalid(() => addPhoto(db, owner, storage(), tripId, {
      buffer: Buffer.from('hello'),
      type: 'image/jpeg',
      name: 'notes.jpg',
    }), 'errors.photoFailed')
    expect(await db.select().from(photos)).toHaveLength(0)
    expect(files()).toEqual([])
  })

  it('removes the row when the files can\'t be written', async () => {
    const broken = {
      ...storage(),
      put: () => Promise.reject(new Error('disk full')),
    }
    const buffer = await png(50)
    await expectInvalid(() => addPhoto(db, owner, broken, tripId, { buffer, type: 'image/png', name: 'a.png' }), 'errors.photoFailed')
    expect(await db.select().from(photos)).toHaveLength(0)
  })

  it('checks the type and size', async () => {
    await expectInvalid(async () => addPhoto(db, owner, storage(), tripId, { buffer: await png(10), type: 'image/heic', name: 'a.heic' }), 'errors.photoType')
    await expectInvalid(() => addPhoto(db, owner, storage(), tripId, {
      buffer: Buffer.alloc(25 * 1024 * 1024 + 1),
      type: 'image/jpeg',
      name: 'big.jpg',
    }), 'errors.photoTooLarge')
  })

  it('moves photos and bumps the trip', async () => {
    const first = await add()
    const second = await add()
    await db.update(trips).set({ updatedAt: '2000-01-01T00:00:00.000Z' })

    expect(await movePhoto(db, owner, second.id, 'up')).toBe(true)
    expect((await photosForTrip(db, tripId, owner)).map(photo => photo.id)).toEqual([second.id, first.id])
    expect(await movePhoto(db, owner, second.id, 'up')).toBe(false)
    expect((await db.select().from(trips))[0]!.updatedAt).not.toBe('2000-01-01T00:00:00.000Z')
  })

  it('updates the caption and only takes stops of the same trip', async () => {
    const stop = (await addStop(db, owner, tripId, { name: 'Lisbon' }))!
    const other = await createTrip(db, owner, { title: 'Elsewhere', startDate: '2026-06-01' })
    const foreign = (await addStop(db, owner, other.id, { name: 'Oslo' }))!
    const photo = await add()

    const updated = await updatePhoto(db, owner, photo.id, {
      caption: '  Tram 28 ',
      stopId: String(stop.id),
    })
    expect(updated?.caption).toBe('Tram 28')
    expect((await photosForTrip(db, tripId, owner))[0].stopName).toBe('Lisbon')

    await expectInvalid(async () => updatePhoto(db, owner, photo.id, {
      caption: '',
      stopId: String(foreign.id),
    }), 'errors.invalidStop')
    expect(await updatePhoto(db, owner, 999, { caption: 'x' })).toBeUndefined()
  })

  it('holds a photo back to guests or to me alone', async () => {
    const open = await add()
    const guests = await add({ visibility: 'guests' })
    const mine = await add({ visibility: 'private' })
    const guest = await testGuest(db, owner.id, 'guest@example.com')
    const seenBy = async (viewer: User | null) => (await photosForTrip(db, tripId, viewer)).map(photo => photo.id)

    expect(await seenBy(null)).toEqual([open.id])
    expect(await seenBy(guest)).toEqual([open.id, guests.id])
    expect(await seenBy(owner)).toEqual([open.id, guests.id, mine.id])
  })

  it('takes guests, private or nothing as a visibility, and never public', async () => {
    const photo = await add({ visibility: 'guests' })
    expect(photo.visibility).toBe('guests')
    expect((await updatePhoto(db, owner, photo.id, { visibility: 'private' }))?.visibility).toBe('private')
    expect((await updatePhoto(db, owner, photo.id, { visibility: '' }))?.visibility).toBeNull()

    await expectInvalid(async () => updatePhoto(db, owner, photo.id, { visibility: 'public' }), 'errors.invalidVisibility')
    await expectInvalid(() => add({ visibility: 'everyone' }), 'errors.invalidVisibility')
  })

  it('removes the files of a whole trip', async () => {
    await add()
    await add()
    await deleteTripPhotos(db, owner, storage(), tripId)
    expect(files()).toEqual([])
  })

  it('swaps a photo\'s image and keeps everything else about it', async () => {
    const photo = await add({ caption: 'Porto', visibility: 'guests' })
    const replaced = await replacePhoto(db, owner, storage(), photo.id, { buffer: await jpeg(3000, 2000), type: 'image/jpeg', name: 'better.jpg' })

    expect(replaced).toMatchObject({
      id: photo.id,
      caption: 'Porto',
      visibility: 'guests',
      position: photo.position,
      hdr: false,
    })
    // The original had no capture time, so it takes the new image's
    expect(replaced?.takenAt).toBe('2026-05-03T14:22:10.000Z')
    expect([replaced?.width, replaced?.height]).toEqual([1600, 2400])
    expect(replaced?.exif).toMatchObject({ width: 2000, height: 3000, format: 'jpeg' })
    expect(files()).toEqual([`${photo.id}-large.webp`, `${photo.id}-thumb.webp`])

    const large = await storage().get(photoKey(photo, 'large'))
    expect(large).not.toBeNull()
  })

  it('turns a replacement away for a photo that isn\'t there or a file it can\'t take', async () => {
    expect(await replacePhoto(db, owner, storage(), 999, { buffer: await png(10), type: 'image/png', name: 'a.png' })).toBeUndefined()

    const photo = await add()
    const buffer = await png(10)
    await expectInvalid(() => replacePhoto(db, owner, storage(), photo.id, { buffer, type: 'image/gif', name: 'a.gif' }), 'errors.photoType')
  })

  it('keeps an HDR large image as a JPEG and everything else as WebP', () => {
    const photo = { id: 7, tripId: 3 }

    expect(photoKey({ ...photo, hdr: true }, 'large')).toBe('photos/3/7-large.jpg')
    expect(photoType({ ...photo, hdr: true }, 'large')).toBe('image/jpeg')
    expect(photoKey({ ...photo, hdr: true }, 'thumb')).toBe('photos/3/7-thumb.webp')
    expect(photoKey(photo, 'large')).toBe('photos/3/7-large.webp')
    expect(photoType(photo, 'large')).toBe('image/webp')
  })

  it('serves local files by photo route', async () => {
    const photo = await add()
    const key = photoKey(photo, 'thumb')
    expect(storage().url(key)).toBe(`/photos/${photo.id}/thumb`)
    const file = await storage().get(key)
    expect(file?.contentType).toBe('image/webp')
    expect(await storage().get('photos/1/999-thumb.webp')).toBeNull()
  })
})

describe('photos on journal entries', () => {
  let db: Db

  beforeEach(async () => {
    db = await testDb()
    owner = await testOwner(db)
  })

  // Rows straight in: these tests are about which entry a photo sits with, not about the files
  async function photoRow(tripId: number, position: number) {
    return (await db.insert(photos).values({
      tripId,
      position,
      width: 1200,
      height: 900,
    }).returning())[0]
  }

  it('gives an entry the photos I tick and takes back the ones I untick', async () => {
    const trip = await createTrip(db, owner, { title: 'Helsinki', startDate: '2024-09-17' })
    const entry = (await addJournalEntry(db, owner, trip.id, { date: '2024-09-26', body: 'Coastal hiking with the boys' }))!
    const added = []
    for (const position of [1, 2, 3])
      added.push(await photoRow(trip.id, position))
    const [a, b, c] = added

    await assignEntryPhotos(db, owner, trip.id, entry.id, [a.id, b.id])
    expect((await photosForTrip(db, trip.id, null)).map(photo => photo.entryId)).toEqual([entry.id, entry.id, null])

    await assignEntryPhotos(db, owner, trip.id, entry.id, [c.id])
    expect((await photosForTrip(db, trip.id, null)).map(photo => photo.entryId)).toEqual([null, null, entry.id])
  })

  it('puts an entry\'s photos in the order I tick them, among the spots they held, leaving the rest be', async () => {
    const trip = await createTrip(db, owner, { title: 'Helsinki', startDate: '2024-09-17' })
    const entry = (await addJournalEntry(db, owner, trip.id, { date: '2024-09-21', body: 'Porkkala' }))!
    const [a, other, b, c] = await Promise.all([1, 2, 3, 4].map(position => photoRow(trip.id, position)))

    await assignEntryPhotos(db, owner, trip.id, entry.id, [c.id, a.id, b.id])

    expect((await photosForTrip(db, trip.id, null)).map(photo => photo.id)).toEqual([c.id, other.id, a.id, b.id])
  })

  it('slots photos in ahead of another, onto its entry, or at the end of an entry\'s run', async () => {
    const trip = await createTrip(db, owner, { title: 'Helsinki', startDate: '2024-09-17' })
    const entry = (await addJournalEntry(db, owner, trip.id, { date: '2024-09-21', body: 'Porkkala' }))!
    const [a, b, c, d] = await Promise.all([1, 2, 3, 4].map(position => photoRow(trip.id, position)))
    await assignEntryPhotos(db, owner, trip.id, entry.id, [a.id, b.id])
    const order = async () => (await photosForTrip(db, trip.id, null)).map(photo => [photo.id, photo.entryId])

    // Dragged within the run, the entry stays as it was
    expect(await placePhotos(db, owner, trip.id, [b.id], { before: a.id })).toBe(true)
    expect(await order()).toEqual([
      [b.id, entry.id],
      [a.id, entry.id],
      [c.id, null],
      [d.id, null],
    ])

    // Into the entry's run at its end, from the loose ones
    expect(await placePhotos(db, owner, trip.id, [d.id], { before: null, entryId: entry.id })).toBe(true)
    expect(await order()).toEqual([
      [b.id, entry.id],
      [a.id, entry.id],
      [d.id, entry.id],
      [c.id, null],
    ])

    // Two at once, in the order given, and off the entry
    expect(await placePhotos(db, owner, trip.id, [a.id, b.id], { before: null, entryId: null })).toBe(true)
    expect(await order()).toEqual([
      [d.id, entry.id],
      [c.id, null],
      [a.id, null],
      [b.id, null],
    ])
  })

  it('places nothing when a photo or the spot isn\'t on the trip', async () => {
    const trip = await createTrip(db, owner, { title: 'Helsinki', startDate: '2024-09-17' })
    const other = await createTrip(db, owner, { title: 'Glasgow', startDate: '2023-07-20' })
    const foreign = (await addJournalEntry(db, owner, other.id, { date: '2023-07-21', body: 'Edinburgh' }))!
    const [a, b] = await Promise.all([1, 2].map(position => photoRow(trip.id, position)))
    const away = await photoRow(other.id, 1)
    const before = await photosForTrip(db, trip.id, null)

    expect(await placePhotos(db, owner, trip.id, [away.id], { before: a.id })).toBe(false)
    expect(await placePhotos(db, owner, trip.id, [b.id], { before: away.id })).toBe(false)
    expect(await placePhotos(db, owner, trip.id, [b.id], { before: b.id })).toBe(false)
    await expect(placePhotos(db, owner, trip.id, [b.id], { before: null, entryId: foreign.id })).rejects.toThrow(ValidationError)
    expect(await photosForTrip(db, trip.id, null)).toEqual(before)
  })

  it('only takes an entry of the photo\'s own trip, and lets go when the entry goes', async () => {
    const trip = await createTrip(db, owner, { title: 'Helsinki', startDate: '2024-09-17' })
    const other = await createTrip(db, owner, { title: 'Glasgow', startDate: '2023-07-20' })
    const entry = (await addJournalEntry(db, owner, trip.id, { date: '2024-09-26', body: 'Assorted Helsinki moments' }))!
    const foreign = (await addJournalEntry(db, owner, other.id, { date: '2023-07-21', body: 'Edinburgh quiet sights' }))!
    const photo = await photoRow(trip.id, 1)

    expect((await updatePhoto(db, owner, photo.id, {
      entryId: String(entry.id),
    }))?.entryId).toBe(entry.id)
    await expect(updatePhoto(db, owner, photo.id, {
      entryId: String(foreign.id),
    })).rejects.toThrow(ValidationError)

    await deleteJournalEntry(db, owner, entry.id)
    expect((await photosForTrip(db, trip.id, null))[0].entryId).toBeNull()
  })
})

describe('what the camera wrote', () => {
  const storage = () => createLocalStorage(root)

  async function upload(input = {}) {
    return (await addPhoto(db, owner, storage(), tripId, { buffer: await shot(), type: 'image/jpeg', name: 'porto.jpg' }, input))!
  }

  async function stored(id: number) {
    return (await db.select({ exif: photos.exif, takenAt: photos.takenAt }).from(photos).where(eq(photos.id, id)))[0]
  }

  it('keeps it all by default, and the stored images carry none of it', async () => {
    const photo = await upload()
    expect(photo.exif).toMatchObject({ make: 'Apple', altitude: 85 })
    expect(photo.exif?.lat).toBeCloseTo(41.1496, 4)
    expect(photo.takenAt).toBe('2026-05-03T14:22:10.000Z')

    for (const name of files()) {
      const metadata = await sharp(join(root, 'photos', String(tripId), name)).metadata()
      expect(metadata.exif).toBeUndefined()
      expect(metadata.xmp).toBeUndefined()
    }
  })

  it('stores no position for an upload that leaves it out', async () => {
    const photo = await upload({ metadata: 'noPlace' })
    const row = await stored(photo.id)

    expect(row.exif).not.toHaveProperty('lat')
    expect(row.exif).not.toHaveProperty('lng')
    expect(row.exif).not.toHaveProperty('altitude')
    expect(row.exif).toMatchObject({ make: 'Apple', iso: 50, offset: '+01:00' })
    expect(row.takenAt).toBe('2026-05-03T14:22:10.000Z')
  })

  it('stores only the file\'s size and kind for an upload that leaves it all out', async () => {
    const photo = await upload({ metadata: 'none' })
    const row = await stored(photo.id)

    expect(row.exif).toEqual({
      width: 400,
      height: 300,
      format: 'jpeg',
      bytes: expect.any(Number),
    })
    expect(row.takenAt).toBeNull()
  })

  it('turns away a choice that isn\'t one', async () => {
    await expectInvalid(() => upload({ metadata: 'some' }), 'errors.invalidMetadata')
    expect(files()).toEqual([])
  })

  it('clears where a photo was taken, or everything the camera wrote, out of the row', async () => {
    const photo = await upload()

    await updatePhoto(db, owner, photo.id, { caption: 'Porto' }, { clear: 'place', lat: '1', lng: '2' })
    const placeless = await stored(photo.id)
    expect(placeless.exif).not.toHaveProperty('lat')
    expect(placeless.exif).not.toHaveProperty('lng')
    expect(placeless.exif).not.toHaveProperty('altitude')
    expect(placeless.exif).toMatchObject({ make: 'Apple' })
    expect(placeless.takenAt).toBe('2026-05-03T14:22:10.000Z')

    await updatePhoto(db, owner, photo.id, { caption: 'Porto' }, { clear: 'camera' })
    const bare = await stored(photo.id)
    expect(bare.exif).toEqual({
      width: 400,
      height: 300,
      format: 'jpeg',
      bytes: expect.any(Number),
    })
    expect(bare.takenAt).toBeNull()
  })

  it('takes a position and time typed by hand, and blank coordinates as none', async () => {
    const photo = await upload()

    // What the form shows back unchanged leaves it all as it was, altitude included
    await updatePhoto(db, owner, photo.id, {}, {
      lat: String(photo.exif?.lat),
      lng: String(photo.exif?.lng),
      takenAt: '2026-05-03T14:22:10',
      clear: '',
    })
    expect(await stored(photo.id)).toEqual({ exif: photo.exif, takenAt: photo.takenAt })

    await updatePhoto(db, owner, photo.id, {}, {
      lat: '38.7223',
      lng: '-9.1393',
      takenAt: '2026-05-04T09:30',
      clear: '',
    })
    const moved = await stored(photo.id)
    expect(moved.exif).toMatchObject({ lat: 38.7223, lng: -9.1393, make: 'Apple' })
    // The altitude was the old spot's
    expect(moved.exif).not.toHaveProperty('altitude')
    expect(moved.takenAt).toBe('2026-05-04T09:30:00.000Z')

    await updatePhoto(db, owner, photo.id, {}, {
      lat: '',
      lng: '',
      takenAt: '',
      clear: '',
    })
    const cleared = await stored(photo.id)
    expect(cleared.exif).not.toHaveProperty('lat')
    expect(cleared.takenAt).toBeNull()
  })

  it('turns away half a position or a time it can\'t read, and changes nothing', async () => {
    const photo = await upload()

    await expectInvalid(() => updatePhoto(db, owner, photo.id, { caption: 'Changed' }, { lat: '38.7', lng: '' }), 'errors.invalidCoordinates')
    await expectInvalid(() => updatePhoto(db, owner, photo.id, { caption: 'Changed' }, { lat: '95', lng: '0' }), 'errors.invalidCoordinates')
    await expectInvalid(() => updatePhoto(db, owner, photo.id, { caption: 'Changed' }, { takenAt: 'yesterday' }), 'errors.invalidTakenAt')
    await expectInvalid(() => updatePhoto(db, owner, photo.id, { caption: 'Changed' }, { clear: 'everything' }), 'errors.invalidMetadata')

    const [row] = await db.select().from(photos).where(eq(photos.id, photo.id))
    expect(row.caption).toBeNull()
    expect(row.exif).toEqual(photo.exif)
  })

  it('leaves the details alone when a save doesn\'t give any', async () => {
    const photo = await upload()
    await updatePhoto(db, owner, photo.id, { caption: 'Porto', visibility: 'guests' })
    expect(await stored(photo.id)).toEqual({ exif: photo.exif, takenAt: photo.takenAt })
  })

  it('doesn\'t bring a cleared position back with a new image that leaves it out', async () => {
    const photo = await upload()
    await updatePhoto(db, owner, photo.id, {}, { clear: 'place' })

    await replacePhoto(db, owner, storage(), photo.id, { buffer: await shot(), type: 'image/jpeg', name: 'again.jpg' }, 'noPlace')
    expect((await stored(photo.id)).exif).not.toHaveProperty('lat')

    // Kept, the new file's position comes in as any other detail it has would
    await replacePhoto(db, owner, storage(), photo.id, { buffer: await shot(), type: 'image/jpeg', name: 'again.jpg' })
    expect((await stored(photo.id)).exif?.lat).toBeCloseTo(41.1496, 4)
  })
})
