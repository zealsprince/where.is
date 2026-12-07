import type { Buffer } from 'node:buffer'
import type { Metadata, Sharp } from 'sharp'
import type { Db } from './db/client.ts'
import type { Photo } from './db/schema.ts'
import type { Storage } from './storage/client.ts'
import type { Field } from './trips.ts'
import type { Viewer } from './visibility.ts'
import { and, asc, desc, eq, gt, inArray, lt, max } from 'drizzle-orm'
import exifReader from 'exif-reader'
import sharp from 'sharp'
import { PHOTO_VISIBILITIES } from '#lib/visibility.ts'
import { photos, stops } from './db/schema.ts'
import { choice, touch, tripEntryId, tripStopId, ValidationError } from './trips.ts'
import { photoVisibleTo } from './visibility.ts'

export const PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const
export const MAX_PHOTO_BYTES = 25 * 1024 * 1024
export const VARIANTS = ['large', 'thumb'] as const
// What a photo can be held back to. There's no public here: a photo is never shown wider than its trip

export type Variant = typeof VARIANTS[number]

export interface PhotoFile {
  buffer: Buffer
  type: string
  name: string
}

export interface PhotoInput {
  caption?: Field
  stopId?: Field | number
  entryId?: Field | number
  /** Empty leaves the photo to its trip's visibility */
  visibility?: Field
}

const FORMATS = new Set(['jpeg', 'png', 'webp'])

// 50 megapixels decodes to about 200 MB, which the 512 MB machine can take one at a time
export const SHARP_OPTIONS = { limitInputPixels: 50_000_000 }

// libvips caches decoded images and runs a thread per core by default. A few hundred uploads in a
// row got the 512 MB machine killed for memory, so I keep no cache and one thread.
sharp.cache(false)
sharp.concurrency(1)

export function isVariant(value: string): value is Variant {
  return (VARIANTS as readonly string[]).includes(value)
}

// The large image's long edge, in px. Sharp enough for the viewer on a high density screen
export const LARGE_SIZE = 2400
const THUMB_SIZE = 480

type Stored = Pick<Photo, 'id' | 'tripId'> & Partial<Pick<Photo, 'hdr'>>

const hdrLarge = (photo: Stored, variant: Variant) => variant === 'large' && photo.hdr === true

export function photoKey(photo: Stored, variant: Variant) {
  return `photos/${photo.tripId}/${photo.id}-${variant}.${hdrLarge(photo, variant)
    ? 'jpg'
    : 'webp'}`
}

export function photoType(photo: Stored, variant: Variant) {
  return hdrLarge(photo, variant)
    ? 'image/jpeg'
    : 'image/webp'
}

function takenAt(exif: Buffer | undefined) {
  if (!exif)
    return null
  try {
    const date = exifReader(exif).Photo?.DateTimeOriginal
    return date instanceof Date && !Number.isNaN(date.getTime())
      ? date.toISOString()
      : null
  }
  catch {
    return null
  }
}

// The gain map pass fails now and then on a photo it managed a moment before, and every time on an older iPhone's
// kind of gain map. A few tries for the first, none for the second, and then the photo goes without its HDR
const GAIN_MAP_TRIES = 3

async function keepingGainMap<T>(run: () => Promise<T>): Promise<T | null> {
  for (let attempt = 0; attempt < GAIN_MAP_TRIES; attempt++) {
    try {
      return await run()
    }
    catch (error) {
      if (String((error as Error).message).includes('UNSUPPORTED_FEATURE'))
        return null
    }
  }

  return null
}

// Sharp 0.35 has keepGainMap at runtime and in its docs, but its type file leaves it out
type KeepsGainMap = Sharp & { keepGainMap: () => Sharp }

export async function processImage(buffer: Buffer) {
  let metadata: Metadata
  try {
    metadata = await sharp(buffer, SHARP_OPTIONS).metadata()
  }
  catch {
    throw new ValidationError('errors.photoFailed')
  }
  if (!FORMATS.has(metadata.format))
    throw new ValidationError('errors.photoType')

  // The colour profile stays, so a photo shot in Display P3 keeps its colours. No EXIF goes along, so no location
  const variant = (size: number, quality: number) => sharp(buffer, SHARP_OPTIONS)
    .autoOrient()
    .resize(size, size, { fit: 'inside', withoutEnlargement: true })
    .keepIccProfile()
    .webp({ quality })
    .toBuffer({ resolveWithObject: true })

  // A JPEG with a gain map, like the one a newer iPhone renders, keeps it through the resize. Sharp only does that
  // JPEG to JPEG, and calls it experimental, so a photo it can't manage that for gets the plain WebP
  const withGainMap = () => (sharp(buffer, SHARP_OPTIONS) as KeepsGainMap)
    .keepGainMap()
    .autoOrient()
    .resize(LARGE_SIZE, LARGE_SIZE, { fit: 'inside', withoutEnlargement: true })
    .keepIccProfile()
    .jpeg({ quality: 85 })
    .toBuffer({ resolveWithObject: true })

  try {
    // One after the other keeps peak memory down on a small machine
    const hdr = metadata.format === 'jpeg' && Boolean(metadata.gainMap)
      ? await keepingGainMap(withGainMap)
      : null
    const large = hdr ?? await variant(LARGE_SIZE, 85)
    const thumb = await variant(THUMB_SIZE, 75)
    return {
      large: large.data,
      thumb: thumb.data,
      width: large.info.width,
      height: large.info.height,
      takenAt: takenAt(metadata.exif),
      hdr: hdr !== null,
    }
  }
  catch {
    throw new ValidationError('errors.photoFailed')
  }
}

function photoValues(db: Db, tripId: number, input: PhotoInput) {
  return {
    caption: input.caption?.trim() || null,
    stopId: tripStopId(db, tripId, input.stopId),
    entryId: tripEntryId(db, tripId, input.entryId),
    visibility: choice(input.visibility, PHOTO_VISIBILITIES, 'errors.invalidVisibility'),
  }
}

export async function addPhoto(db: Db, storage: Storage, tripId: number, file: PhotoFile, input: PhotoInput = {}): Promise<Photo> {
  if (!(PHOTO_TYPES as readonly string[]).includes(file.type))
    throw new ValidationError('errors.photoType')
  if (file.buffer.length > MAX_PHOTO_BYTES)
    throw new ValidationError('errors.photoTooLarge')

  const values = photoValues(db, tripId, input)
  const image = await processImage(file.buffer)

  const photo = db.transaction((tx) => {
    const { last } = tx.select({
      last: max(photos.position),
    }).from(photos).where(eq(photos.tripId, tripId)).get() ?? {}
    return tx.insert(photos).values({
      ...values,
      tripId,
      position: (last ?? 0) + 1,
      width: image.width,
      height: image.height,
      takenAt: image.takenAt,
      hdr: image.hdr,
    }).returning().get()
  })

  try {
    await storage.put(photoKey(photo, 'large'), image.large, photoType(photo, 'large'))
    await storage.put(photoKey(photo, 'thumb'), image.thumb, photoType(photo, 'thumb'))
  }
  catch {
    db.delete(photos).where(eq(photos.id, photo.id)).run()
    await storage.delete(VARIANTS.map(variant => photoKey(photo, variant))).catch(() => {})
    throw new ValidationError('errors.photoFailed')
  }

  touch(db, tripId)
  return photo
}

// A new image for a photo already on the site, say a better render of the same shot. Its place, caption, entry and
// who sees it all stay. The capture time stays too, unless it had none
export async function replacePhoto(db: Db, storage: Storage, id: number, file: PhotoFile): Promise<Photo | undefined> {
  if (!(PHOTO_TYPES as readonly string[]).includes(file.type))
    throw new ValidationError('errors.photoType')
  if (file.buffer.length > MAX_PHOTO_BYTES)
    throw new ValidationError('errors.photoTooLarge')

  const old = db.select().from(photos).where(eq(photos.id, id)).get()
  if (!old)
    return undefined

  const image = await processImage(file.buffer)
  const next = { ...old, hdr: image.hdr }
  try {
    await storage.put(photoKey(next, 'large'), image.large, photoType(next, 'large'))
    await storage.put(photoKey(next, 'thumb'), image.thumb, photoType(next, 'thumb'))
  }
  catch {
    throw new ValidationError('errors.photoFailed')
  }

  const photo = db.update(photos)
    .set({
      width: image.width,
      height: image.height,
      hdr: image.hdr,
      takenAt: old.takenAt ?? image.takenAt,
    })
    .where(eq(photos.id, id))
    .returning()
    .get()

  // The large image moved to the other format's key, so the old one would only sit there
  if (old.hdr !== image.hdr) {
    await storage.delete([
      photoKey(old, 'large'),
    ]).catch(() => {})
  }

  touch(db, old.tripId)
  return photo
}

// A batch lands in the order the files came in, and a phone doesn't hand them over in the order they were shot.
// The new photos trade places among themselves by capture time, and one without a time keeps the place it got
export function orderByTakenAt(db: Db, added: Pick<Photo, 'id' | 'position' | 'takenAt'>[]) {
  const dated = added.filter(photo => photo.takenAt !== null)
  const slots = dated.map(photo => photo.position).toSorted((a, b) => a - b)
  const chronological = dated.toSorted((a, b) => a.takenAt!.localeCompare(b.takenAt!) || a.position - b.position)

  db.transaction((tx) => {
    for (const [index, photo] of chronological.entries()) {
      if (photo.position !== slots[index])
        tx.update(photos).set({ position: slots[index] }).where(eq(photos.id, photo.id)).run()
    }
  })
}

export function updatePhoto(db: Db, id: number, input: PhotoInput): Photo | undefined {
  const existing = db.select({ tripId: photos.tripId }).from(photos).where(eq(photos.id, id)).get()
  if (!existing)
    return undefined
  const photo = db.update(photos)
    .set(photoValues(db, existing.tripId, input))
    .where(eq(photos.id, id))
    .returning()
    .get()
  touch(db, existing.tripId)
  return photo
}

export async function deletePhoto(db: Db, storage: Storage, id: number) {
  const photo = db.delete(photos).where(eq(photos.id, id)).returning().get()
  if (!photo)
    return false
  touch(db, photo.tripId)
  await storage.delete(VARIANTS.map(variant => photoKey(photo, variant)))
  return true
}

// The rows go with the trip through the cascade, the files have to be removed by hand
export async function deleteTripPhotos(db: Db, storage: Storage, tripId: number) {
  const rows = db.select({ id: photos.id, tripId: photos.tripId, hdr: photos.hdr }).from(photos).where(eq(photos.tripId, tripId)).all()
  await storage.delete(rows.flatMap(photo => VARIANTS.map(variant => photoKey(photo, variant))))
}

export function movePhoto(db: Db, id: number, direction: 'up' | 'down') {
  return db.transaction((tx) => {
    const photo = tx.select().from(photos).where(eq(photos.id, id)).get()
    if (!photo)
      return false
    const neighbour = tx.select()
      .from(photos)
      .where(and(
        eq(photos.tripId, photo.tripId),
        direction === 'up'
          ? lt(photos.position, photo.position)
          : gt(photos.position, photo.position),
      ))
      .orderBy(direction === 'up'
        ? desc(photos.position)
        : asc(photos.position))
      .limit(1)
      .get()
    if (!neighbour)
      return false
    tx.update(photos).set({ position: neighbour.position }).where(eq(photos.id, photo.id)).run()
    tx.update(photos).set({ position: photo.position }).where(eq(photos.id, neighbour.id)).run()
    touch(tx, photo.tripId)
    return true
  })
}

export function photoInTrip(db: Db, id: number, tripId: number) {
  return Boolean(db.select({ id: photos.id }).from(photos).where(and(eq(photos.id, id), eq(photos.tripId, tripId))).get())
}

// The viewer isn't optional, so no page can list a trip's photos without saying who is looking. Whether they may see
// the trip at all is for the caller to have checked
export function photosForTrip(db: Db, tripId: number, viewer: Viewer) {
  return db.select({
    id: photos.id,
    stopId: photos.stopId,
    stopName: stops.name,
    entryId: photos.entryId,
    position: photos.position,
    caption: photos.caption,
    width: photos.width,
    height: photos.height,
    takenAt: photos.takenAt,
    visibility: photos.visibility,
  })
    .from(photos)
    .leftJoin(stops, eq(stops.id, photos.stopId))
    .where(and(eq(photos.tripId, tripId), photoVisibleTo(viewer)))
    .orderBy(asc(photos.position))
    .all()
}

// Sets which of a trip's photos go with one entry: the given ones join it, any others it had go back to none
export function assignEntryPhotos(db: Db, tripId: number, entryId: number, photoIds: readonly number[]) {
  db.transaction((tx) => {
    tx.update(photos)
      .set({ entryId: null })
      .where(and(eq(photos.tripId, tripId), eq(photos.entryId, entryId)))
      .run()
    if (photoIds.length) {
      tx.update(photos)
        .set({ entryId })
        .where(and(eq(photos.tripId, tripId), inArray(photos.id, [...photoIds])))
        .run()
    }
    touch(tx, tripId)
  })
}
