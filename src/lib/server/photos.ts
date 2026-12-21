import type { Buffer } from 'node:buffer'
import type { Metadata, Sharp } from 'sharp'
import type { PhotoExif, PhotoMetadata } from '#lib/exif.ts'
import type { Db } from './db/client.ts'
import type { Photo } from './db/schema.ts'
import type { Actor, Viewer } from './policy.ts'
import type { Storage } from './storage/client.ts'
import type { Field } from './trips.ts'
import { and, asc, desc, eq, gt, inArray, isNull, lt, max, sql } from 'drizzle-orm'
import exifReader from 'exif-reader'
import sharp from 'sharp'
import { leaveOut, PHOTO_METADATA } from '#lib/exif.ts'
import { PHOTO_VISIBILITIES } from '#lib/visibility.ts'
import { journalEntries, photos, stops, trips, users } from './db/schema.ts'
import { entriesEditableBy, photosEditableBy, photosReadableBy, storageLimitOf } from './policy.ts'
import { choice, coordinate, editableTrip, touch, tripEntryId, tripStopId, ValidationError } from './trips.ts'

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
  /** Only read on upload: how much of what the file says about itself is kept. Empty keeps it all */
  metadata?: Field
}

// What I write by hand over what the camera said. Clearing goes first, and anything typed beside it is ignored
export interface PhotoDetailsInput {
  lat?: Field | number
  lng?: Field | number
  /** The camera's clock as a datetime-local field gives it, or a full ISO time */
  takenAt?: Field
  /** place or camera, to take that out of the row */
  clear?: Field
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

type Tags = ReturnType<typeof exifReader>

function readTags(exif: Buffer | undefined): Tags | null {
  if (!exif)
    return null

  try {
    return exifReader(exif)
  }
  catch {
    return null
  }
}

// The camera's clock as it read, kept as if it were UTC, so the time shows the same wherever it's looked at
function takenAt(tags: Tags | null) {
  const date = tags?.Photo?.DateTimeOriginal
  return date instanceof Date && !Number.isNaN(date.getTime())
    ? date.toISOString()
    : null
}

// Cameras pad their strings with spaces and nulls
function text(value: unknown) {
  return typeof value === 'string'
    ? value.replaceAll('\0', '').trim() || undefined
    : undefined
}

function positive(value: unknown) {
  return typeof value === 'number' && Number.isFinite(value) && value > 0
    ? value
    : undefined
}

// Degrees, minutes and seconds, south and west below zero
function degrees(dms: unknown, ref: unknown, negative: 'S' | 'W') {
  if (!Array.isArray(dms) || dms.length !== 3 || !dms.every(part => typeof part === 'number' && Number.isFinite(part)))
    return undefined

  const value = dms[0] + dms[1] / 60 + dms[2] / 3600
  return typeof ref === 'string' && ref.trim().toUpperCase() === negative
    ? -value
    : value
}

export function photoExif(metadata: Metadata, tags: Tags | null, bytes: number): PhotoExif {
  const photo = tags?.Photo
  const gps = tags?.GPSInfo
  const lat = degrees(gps?.GPSLatitude, gps?.GPSLatitudeRef, 'S')
  const lng = degrees(gps?.GPSLongitude, gps?.GPSLongitudeRef, 'W')
  const altitude = typeof gps?.GPSAltitude === 'number' && Number.isFinite(gps.GPSAltitude)
    ? gps.GPSAltitudeRef === 1
      ? -gps.GPSAltitude
      : gps.GPSAltitude
    : undefined
  const offset = text(photo?.OffsetTimeOriginal)

  // The size it's seen at, so a portrait shot stored on its side still reads as tall
  const upright = metadata.autoOrient ?? metadata

  const exif: PhotoExif = {
    make: text(tags?.Image?.Make),
    model: text(tags?.Image?.Model),
    lens: text(photo?.LensModel),
    focalLength: positive(photo?.FocalLength),
    focalLength35: positive(photo?.FocalLengthIn35mmFilm),
    aperture: positive(photo?.FNumber),
    exposure: positive(photo?.ExposureTime),
    iso: positive(photo?.ISOSpeedRatings),
    // A phone that never got a fix writes zeroes, which is a spot in the Atlantic
    ...lat !== undefined && lng !== undefined && (lat !== 0 || lng !== 0)
      ? { lat, lng, altitude }
      : {},
    offset: offset && /^[+-]\d{2}:\d{2}$/.test(offset)
      ? offset
      : undefined,
    width: positive(upright.width),
    height: positive(upright.height),
    format: metadata.format,
    bytes,
  }

  return Object.fromEntries(Object.entries(exif).filter(([, value]) => value !== undefined)) as PhotoExif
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

  const tags = readTags(metadata.exif)

  // The colour profile stays, so a photo shot in Display P3 keeps its colours. No EXIF goes along in the images
  // themselves: what's worth keeping of it is read out above and kept with the photo, where its visibility applies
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
      takenAt: takenAt(tags),
      exif: photoExif(metadata, tags, buffer.length),
      hdr: hdr !== null,
    }
  }
  catch {
    throw new ValidationError('errors.photoFailed')
  }
}

async function photoValues(db: Pick<Db, 'select'>, tripId: number, input: PhotoInput) {
  return {
    caption: input.caption?.trim() || null,
    stopId: await tripStopId(db, tripId, input.stopId),
    entryId: await tripEntryId(db, tripId, input.entryId),
    visibility: choice(input.visibility, PHOTO_VISIBILITIES, 'errors.invalidVisibility'),
  }
}

// The bytes a set of photos fill in storage. A photo not weighed yet counts as nothing. Postgres sums into a
// bigint, which comes back as text
export function bytesUsed() {
  return sql<number>`coalesce(sum(${photos.bytes}), 0)`.mapWith(Number)
}

// What a photo's copies in storage weigh, every variant together
function storedBytes(image: Record<Variant, Buffer>) {
  return VARIANTS.reduce((total, variant) => total + image[variant].length, 0)
}

// Photos put up before sizes were kept have none on file and count as nothing. This weighs their copies where they
// lie in storage and writes that down, so a space's count is what it really fills. A photo with a copy missing is
// left as it was, and one already weighed is never touched, so it's safe to run at every boot
export async function weighPhotos(db: Db, storage: Storage) {
  const unweighed = await db.select({ id: photos.id, tripId: photos.tripId, hdr: photos.hdr })
    .from(photos)
    .where(isNull(photos.bytes))

  if (!unweighed.length)
    return { weighed: 0, missing: 0 }

  const sizes = await storage.sizes('photos/')
  let weighed = 0

  for (const photo of unweighed) {
    const copies = VARIANTS.map(variant => sizes.get(photoKey(photo, variant)))
    if (copies.includes(undefined))
      continue

    await db.update(photos)
      .set({
        bytes: copies.reduce<number>((total, size) => total + size!, 0),
      })
      .where(and(eq(photos.id, photo.id), isNull(photos.bytes)))
    weighed++
  }

  return { weighed, missing: unweighed.length - weighed }
}

// How many bytes a space fills and how many it may, null for no limit. Counted over the owner's trips, whoever put
// each photo up
export async function storageRoom(db: Pick<Db, 'select'>, ownerId: number) {
  const [owner] = await db.select({ id: users.id, role: users.role, storageLimit: users.storageLimit }).from(users).where(eq(users.id, ownerId))
  const [{ used }] = await db.select({
    used: bytesUsed(),
  }).from(photos).innerJoin(trips, eq(trips.id, photos.tripId)).where(eq(trips.ownerId, ownerId))

  return {
    used,
    limit: owner
      ? storageLimitOf(owner)
      : 0,
  }
}

// A space takes nothing that would fill it past its limit, so one traveller can't fill the storage for everyone.
// Before the image is worked on there's no size yet, and a byte stands in for it: a full space turns it away all the
// same. freed is what a photo being replaced gives back
async function makeRoom(db: Pick<Db, 'select'>, ownerId: number, bytes = 1, freed = 0) {
  const { used, limit } = await storageRoom(db, ownerId)
  if (limit !== null && used - freed + bytes > limit)
    throw new ValidationError('errors.storageQuota')
}

function photoMetadata(value: Field): PhotoMetadata {
  return choice(value, PHOTO_METADATA, 'errors.invalidMetadata') ?? 'keep'
}

// What's left of a worked image once the uploader has said what to leave out. Only the row carries any of it,
// the stored copies have none (see processImage)
function kept<Image extends { exif: PhotoExif, takenAt: string | null }>(image: Image, metadata: PhotoMetadata): Image {
  if (metadata === 'keep')
    return image

  return {
    ...image,
    exif: leaveOut(image.exif, metadata === 'none'
      ? 'camera'
      : 'place'),
    takenAt: metadata === 'none'
      ? null
      : image.takenAt,
  }
}

// The camera's clock is kept as if it were UTC, so a time typed in without a zone is read the same way
const TAKEN_AT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?Z?$/

function takenAtValue(value: Field) {
  const text = value?.trim()
  if (!text)
    return null

  const time = TAKEN_AT.test(text)
    ? Date.parse(text.endsWith('Z')
        ? text
        : `${text}Z`)
    : Number.NaN
  if (Number.isNaN(time))
    throw new ValidationError('errors.invalidTakenAt')
  return new Date(time).toISOString()
}

// The exif and capture time a photo has after a hand edit. A position typed in drops the altitude the camera had,
// which belonged to the old spot
function photoDetails(photo: Pick<Photo, 'exif' | 'takenAt'>, input: PhotoDetailsInput) {
  const exif = photo.exif ?? {}
  const clear = choice(input.clear ?? null, ['place', 'camera'] as const, 'errors.invalidMetadata')
  if (clear === 'camera') {
    return {
      exif: leaveOut(exif, 'camera'),
      takenAt: null,
    }
  }
  if (clear === 'place') {
    return {
      exif: leaveOut(exif, 'place'),
      takenAt: photo.takenAt,
    }
  }

  const lat = coordinate(input.lat, 90)
  const lng = coordinate(input.lng, 180)
  if ((lat === null) !== (lng === null))
    throw new ValidationError('errors.invalidCoordinates')

  const takenAt = takenAtValue(input.takenAt)
  if (lat === null || lng === null) {
    return {
      exif: leaveOut(exif, 'place'),
      takenAt,
    }
  }

  const moved = lat !== exif.lat || lng !== exif.lng
  return {
    exif: moved
      ? {
          ...leaveOut(exif, 'place'),
          lat,
          lng,
        }
      : exif,
    takenAt,
  }
}

// Undefined for a trip that isn't there or isn't the actor's to add to. That's asked before the image is worked on,
// and again in the transaction that adds the row. So is whether the trip's space has room
export async function addPhoto(db: Db, actor: Actor, storage: Storage, tripId: number, file: PhotoFile, input: PhotoInput = {}): Promise<Photo | undefined> {
  const trip = await editableTrip(db, actor, tripId)
  if (!trip)
    return undefined

  await makeRoom(db, trip.ownerId)

  if (!(PHOTO_TYPES as readonly string[]).includes(file.type))
    throw new ValidationError('errors.photoType')
  if (file.buffer.length > MAX_PHOTO_BYTES)
    throw new ValidationError('errors.photoTooLarge')

  const values = await photoValues(db, tripId, input)
  const metadata = photoMetadata(input.metadata)
  const image = kept(await processImage(file.buffer), metadata)

  const photo = await db.transaction(async (tx) => {
    const trip = await editableTrip(tx, actor, tripId)
    if (!trip)
      return undefined

    await makeRoom(tx, trip.ownerId, storedBytes(image))

    const { last } = (await tx.select({
      last: max(photos.position),
    }).from(photos).where(eq(photos.tripId, tripId)))[0] ?? {}
    const [row] = await tx.insert(photos).values({
      ...values,
      tripId,
      position: (last ?? 0) + 1,
      width: image.width,
      height: image.height,
      takenAt: image.takenAt,
      exif: image.exif,
      hdr: image.hdr,
      bytes: storedBytes(image),
      addedBy: actor.id,
    }).returning()
    return row
  })
  if (!photo)
    return undefined

  try {
    await storage.put(photoKey(photo, 'large'), image.large, photoType(photo, 'large'))
    await storage.put(photoKey(photo, 'thumb'), image.thumb, photoType(photo, 'thumb'))
  }
  catch {
    await db.delete(photos).where(and(eq(photos.id, photo.id), photosEditableBy(actor)))
    await storage.delete(VARIANTS.map(variant => photoKey(photo, variant))).catch(() => {})
    throw new ValidationError('errors.photoFailed')
  }

  await touch(db, tripId)
  return photo
}

// A new image for a photo already on the site, say a better render of the same shot. Its place, caption, entry and
// who sees it all stay. The capture time stays too, unless it had none. What the new file says about itself goes
// over what the old one did, so sending the original fills in what an export left out
export async function replacePhoto(db: Db, actor: Actor, storage: Storage, id: number, file: PhotoFile, metadata: Field = null): Promise<Photo | undefined> {
  const mine = and(eq(photos.id, id), photosEditableBy(actor))
  const keep = photoMetadata(metadata)

  if (!(PHOTO_TYPES as readonly string[]).includes(file.type))
    throw new ValidationError('errors.photoType')
  if (file.buffer.length > MAX_PHOTO_BYTES)
    throw new ValidationError('errors.photoTooLarge')

  const [old] = await db.select().from(photos).where(mine)
  if (!old)
    return undefined

  // The new copies overwrite the old ones in storage before the row changes, so the room is asked first
  const image = kept(await processImage(file.buffer), keep)
  const [trip] = await db.select({ ownerId: trips.ownerId }).from(trips).where(eq(trips.id, old.tripId))
  await makeRoom(db, trip.ownerId, storedBytes(image), old.bytes ?? 0)

  const next = { ...old, hdr: image.hdr }
  try {
    await storage.put(photoKey(next, 'large'), image.large, photoType(next, 'large'))
    await storage.put(photoKey(next, 'thumb'), image.thumb, photoType(next, 'thumb'))
  }
  catch {
    throw new ValidationError('errors.photoFailed')
  }

  const [photo] = await db.update(photos)
    .set({
      width: image.width,
      height: image.height,
      hdr: image.hdr,
      bytes: storedBytes(image),
      takenAt: old.takenAt ?? image.takenAt,
      exif: {
        ...old.exif,
        ...image.exif,
      },
    })
    .where(mine)
    .returning()
  if (!photo)
    return undefined

  // The large image moved to the other format's key, so the old one would only sit there
  if (old.hdr !== image.hdr) {
    await storage.delete([
      photoKey(old, 'large'),
    ]).catch(() => {})
  }

  await touch(db, old.tripId)
  return photo
}

// A batch lands in the order the files came in, and a phone doesn't hand them over in the order they were shot.
// The new photos trade places among themselves by capture time, and one without a time keeps the place it got
export async function orderByTakenAt(db: Db, actor: Actor, added: Pick<Photo, 'id' | 'position' | 'takenAt'>[]) {
  const dated = added.filter(photo => photo.takenAt !== null)
  const slots = dated.map(photo => photo.position).toSorted((a, b) => a - b)
  const chronological = dated.toSorted((a, b) => a.takenAt!.localeCompare(b.takenAt!) || a.position - b.position)

  await db.transaction(async (tx) => {
    for (const [index, photo] of chronological.entries()) {
      if (photo.position !== slots[index])
        await tx.update(photos).set({ position: slots[index] }).where(and(eq(photos.id, photo.id), photosEditableBy(actor)))
    }
  })
}

// Details are only changed when they're given, so a form that doesn't show them leaves them as they are
export async function updatePhoto(db: Db, actor: Actor, id: number, input: PhotoInput, details?: PhotoDetailsInput): Promise<Photo | undefined> {
  const mine = and(eq(photos.id, id), photosEditableBy(actor))

  return db.transaction(async (tx) => {
    const [existing] = await tx.select({ tripId: photos.tripId, exif: photos.exif, takenAt: photos.takenAt }).from(photos).where(mine)
    if (!existing)
      return undefined

    const [photo] = await tx.update(photos)
      .set({
        ...await photoValues(tx, existing.tripId, input),
        ...details && photoDetails(existing, details),
      })
      .where(mine)
      .returning()
    await touch(tx, existing.tripId)
    return photo
  })
}

export async function deletePhoto(db: Db, actor: Actor, storage: Storage, id: number) {
  const [photo] = await db.delete(photos).where(and(eq(photos.id, id), photosEditableBy(actor))).returning()
  if (!photo)
    return false
  await touch(db, photo.tripId)
  await storage.delete(VARIANTS.map(variant => photoKey(photo, variant)))
  return true
}

// The rows go with the trip through the cascade, the files have to be removed by hand
export async function deleteTripPhotos(db: Db, actor: Actor, storage: Storage, tripId: number) {
  const rows = await db.select({ id: photos.id, tripId: photos.tripId, hdr: photos.hdr })
    .from(photos)
    .where(and(eq(photos.tripId, tripId), photosEditableBy(actor)))
  await storage.delete(rows.flatMap(photo => VARIANTS.map(variant => photoKey(photo, variant))))
}

export async function movePhoto(db: Db, actor: Actor, id: number, direction: 'up' | 'down') {
  return db.transaction(async (tx) => {
    const [photo] = await tx.select().from(photos).where(and(eq(photos.id, id), photosEditableBy(actor)))
    if (!photo)
      return false
    const [neighbour] = await tx.select()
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
    if (!neighbour)
      return false
    await tx.update(photos).set({ position: neighbour.position }).where(eq(photos.id, photo.id))
    await tx.update(photos).set({ position: photo.position }).where(eq(photos.id, neighbour.id))
    await touch(tx, photo.tripId)
    return true
  })
}

// Puts photos at one spot on a trip, together and in the order given: ahead of the photo named in before, or at the end
// of the entry's run when before is null and an entry is named, or at the end of the trip. Named, the entry goes onto
// each of them, and null takes them off theirs. False when any of them isn't the actor's to move or before isn't
// on the trip, and nothing changes then.
//
// Everyone else's photos keep their order among themselves. Their position numbers can still shift to make room,
// which is the one write this makes to a photo the actor couldn't edit
export async function placePhotos(db: Db, actor: Actor, tripId: number, ids: readonly number[], to: { before: number | null, entryId?: number | null }) {
  const moving = [
    ...new Set(ids),
  ]
  if (!moving.length || (to.before !== null && moving.includes(to.before)))
    return false

  return db.transaction(async (tx) => {
    const held = await tx.select({ id: photos.id })
      .from(photos)
      .where(and(eq(photos.tripId, tripId), inArray(photos.id, moving), photosEditableBy(actor)))
    if (held.length !== moving.length)
      return false

    const entryId = to.entryId === undefined
      ? undefined
      : await tripEntryId(tx, tripId, to.entryId)

    const all = await tx.select({ id: photos.id, position: photos.position, entryId: photos.entryId })
      .from(photos)
      .where(eq(photos.tripId, tripId))
      .orderBy(asc(photos.position), asc(photos.id))
    const rest = all.filter(photo => !moving.includes(photo.id))

    // Where they go among the rest
    let at = rest.length
    if (to.before !== null) {
      at = rest.findIndex(photo => photo.id === to.before)
      if (at < 0)
        return false
    }
    else if (entryId !== undefined && entryId !== null) {
      const last = rest.findLastIndex(photo => photo.entryId === entryId)
      if (last >= 0)
        at = last + 1
    }

    const order = rest.map(photo => photo.id)
    order.splice(at, 0, ...moving)

    // Numbered from where the trip's first photo already was, so a trip that starts at 1 keeps doing so
    const start = all[0]?.position ?? 1
    const was = new Map(all.map(photo => [photo.id, photo.position]))
    for (const [index, id] of order.entries()) {
      if (was.get(id) !== start + index)
        await tx.update(photos).set({ position: start + index }).where(eq(photos.id, id))
    }

    if (entryId !== undefined)
      await tx.update(photos).set({ entryId }).where(inArray(photos.id, moving))

    await touch(tx, tripId)
    return true
  })
}

export async function photoInTrip(db: Db, id: number, tripId: number) {
  return Boolean((await db.select({ id: photos.id }).from(photos).where(and(eq(photos.id, id), eq(photos.tripId, tripId))))[0])
}

// The viewer isn't optional, so no page can list a trip's photos without saying who is looking. Whether they may see
// the trip at all is for the caller to have checked
export async function photosForTrip(db: Db, tripId: number, viewer: Viewer) {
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
    exif: photos.exif,
    visibility: photos.visibility,
    addedBy: photos.addedBy,
  })
    .from(photos)
    .leftJoin(stops, eq(stops.id, photos.stopId))
    .where(and(eq(photos.tripId, tripId), photosReadableBy(viewer)))
    .orderBy(asc(photos.position))
}

// Sets which of a trip's photos go with one entry: the given ones join it, any others it had go back to none. An
// editor does this only for an entry of their own, and moves only photos of their own. The photos come in the order
// I want them on the entry, the first its cover. They trade places only among the spots they already hold in the trip,
// so every other photo stays where it was
export async function assignEntryPhotos(db: Db, actor: Actor, tripId: number, entryId: number, photoIds: readonly number[]) {
  await db.transaction(async (tx) => {
    if (!await editableTrip(tx, actor, tripId))
      return

    const [entry] = await tx.select({ id: journalEntries.id })
      .from(journalEntries)
      .where(and(eq(journalEntries.id, entryId), eq(journalEntries.tripId, tripId), entriesEditableBy(actor)))
    if (!entry)
      return

    await tx.update(photos)
      .set({ entryId: null })
      .where(and(eq(photos.tripId, tripId), eq(photos.entryId, entryId), photosEditableBy(actor)))
    if (photoIds.length) {
      await tx.update(photos)
        .set({ entryId })
        .where(and(eq(photos.tripId, tripId), inArray(photos.id, [...photoIds]), photosEditableBy(actor)))
    }

    // Only the photos this editor may move trade places, so someone else's photo on the entry keeps its spot
    const held = await tx.select({ id: photos.id, position: photos.position })
      .from(photos)
      .where(and(eq(photos.tripId, tripId), eq(photos.entryId, entryId), photosEditableBy(actor)))
      .orderBy(asc(photos.position))
    const order = [
      ...new Set(photoIds),
    ].filter(id => held.some(photo => photo.id === id))

    for (const [index, id] of order.entries()) {
      if (held[index].id !== id)
        await tx.update(photos).set({ position: held[index].position }).where(eq(photos.id, id))
    }

    await touch(tx, tripId)
  })
}
