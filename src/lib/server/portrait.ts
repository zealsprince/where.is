import type { Buffer } from 'node:buffer'
import type { Db } from './db/client.ts'
import type { Storage } from './storage/client.ts'
import { eq } from 'drizzle-orm'
import sharp from 'sharp'
import { users } from './db/schema.ts'
import { MAX_PHOTO_BYTES, PHOTO_TYPES, SHARP_OPTIONS } from './photos.ts'
import { ValidationError } from './trips.ts'

// My photo in the passport's frame. There's only ever one, so it lives at one key
export const PORTRAIT_KEY = 'portrait.webp'

const owner = () => eq(users.role, 'owner')

// When I last set it, or null for none. It goes in the photo's URL, so a new one is never served from an old cache
export async function portraitStamp(db: Db) {
  return (await db.select({ portraitAt: users.portraitAt }).from(users).where(owner()))[0]?.portraitAt ?? null
}

export async function setPortrait(db: Db, storage: Storage, file: { buffer: Buffer, type: string }) {
  if (!(PHOTO_TYPES as readonly string[]).includes(file.type))
    throw new ValidationError('errors.photoType')
  if (file.buffer.length > MAX_PHOTO_BYTES)
    throw new ValidationError('errors.photoTooLarge')

  // Cut to the frame's 4:5, taking the middle of whatever was sent
  let portrait: Buffer
  try {
    portrait = await sharp(file.buffer, SHARP_OPTIONS)
      .autoOrient()
      .resize(480, 600, { fit: 'cover', position: 'attention' })
      .webp({ quality: 82 })
      .toBuffer()
  }
  catch {
    throw new ValidationError('errors.photoFailed')
  }

  await storage.put(PORTRAIT_KEY, portrait, 'image/webp')
  await db.update(users).set({
    portraitAt: new Date().toISOString(),
  }).where(owner())
}

export async function clearPortrait(db: Db, storage: Storage) {
  await storage.delete([PORTRAIT_KEY])
  await db.update(users).set({ portraitAt: null }).where(owner())
}
