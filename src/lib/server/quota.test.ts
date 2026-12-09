import type { Db } from './db/client.ts'
import type { Trip, User } from './db/schema.ts'
import { mkdtempSync, readdirSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { count, eq } from 'drizzle-orm'
import sharp from 'sharp'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { addPhotosCommand } from './commands.ts'
import { photos, users } from './db/schema.ts'
import { testDb, testGuest, testOwner, testTraveller } from './db/testing.ts'
import { setMember } from './members.ts'
import { addPhoto, photoKey, replacePhoto, storageRoom, VARIANTS } from './photos.ts'
import { DEFAULT_STORAGE_LIMIT, setSpacesMode, setStorageAllowance } from './policy.ts'
import { listTravellers, setStorageLimit } from './spaces.ts'
import { createLocalStorage } from './storage/client.ts'
import { createTrip, ValidationError } from './trips.ts'

vi.mock('$app/env/private', () => ({
  ORIGIN: 'https://where.example',
  OWNER_EMAIL: 'owner@example.com',
  RESEND_API_KEY: undefined,
  ORS_API_KEY: undefined,
  EMAIL_FROM: 'test@example.com',
}))

// How much storage a space's photos fill. Me, A, with no limit, and Sam, a traveller, under an allowance of two photos'
// worth, measured off one of mine. Every plain test photo comes out of the resize the same size

let db: Db
let root: string
let a: User
let sam: User
let editor: User
let mine: Trip
let theirs: Trip
let size: number

const storage = () => createLocalStorage(root)

async function file(name = 'a.png', { width = 40, height = 30, noisy = false } = {}) {
  return {
    buffer: await sharp({
      create: {
        width,
        height,
        channels: 3,
        background: '#4a7',
        ...noisy
          ? {
              noise: { type: 'gaussian', mean: 128, sigma: 60 },
            }
          : {},
      },
    }).png().toBuffer(),
    type: 'image/png',
    name,
  }
}

const upload = async (actor: User, trip: Trip) => addPhoto(db, actor, storage(), trip.id, await file())

async function photosOn(trip: Trip) {
  return (await db.select({
    total: count(),
  }).from(photos).where(eq(photos.tripId, trip.id)))[0].total
}

const files = () => readdirSync(root, { recursive: true }).map(String).filter(path => path.includes('.')).length

// What a photo's copies weigh on disk, every variant together
const onDisk = (photo: Parameters<typeof photoKey>[0]) => VARIANTS.reduce((total, variant) => total + statSync(join(root, photoKey(photo, variant))).size, 0)

beforeEach(async () => {
  db = await testDb()
  root = mkdtempSync(join(tmpdir(), 'quota-'))
  setSpacesMode('invite')

  a = await testOwner(db, 'a@example.com')
  sam = await testTraveller(db, 'sam@example.com', 'sam')
  editor = await testGuest(db, sam.id, 'editor@example.com')
  mine = await createTrip(db, a, { title: 'Mine', startDate: '2026-01-01' })
  theirs = await createTrip(db, sam, { title: 'Sam\'s', startDate: '2026-02-01' })
  await setMember(db, sam, theirs.id, editor.id, 'editor')

  size = (await upload(a, mine))!.bytes!
  setStorageAllowance(2 * size)
})

afterEach(() => {
  rmSync(root, { recursive: true, force: true })
  setSpacesMode('off')
  setStorageAllowance(DEFAULT_STORAGE_LIMIT)
})

describe('a space\'s room for photos', () => {
  it('keeps what each photo\'s copies in storage weigh, together', async () => {
    const photo = (await upload(sam, theirs))!

    expect(photo.bytes).toBe(onDisk(photo))
    expect(photo.bytes).toBe(size)
  })

  it('takes photos up to the allowance and turns the next away, leaving no row or file behind', async () => {
    await upload(sam, theirs)
    await upload(sam, theirs)
    expect(await storageRoom(db, sam.id)).toEqual({ used: 2 * size, limit: 2 * size })

    const filesBefore = files()
    await expect(upload(sam, theirs)).rejects.toMatchObject({ key: 'errors.storageQuota' })
    expect(await photosOn(theirs)).toBe(2)
    expect(files()).toBe(filesBefore)
  })

  it('turns away a photo that would only just go past it', async () => {
    setStorageAllowance(2 * size - 1)
    await upload(sam, theirs)

    await expect(upload(sam, theirs)).rejects.toMatchObject({ key: 'errors.storageQuota' })
    expect(await storageRoom(db, sam.id)).toEqual({ used: size, limit: 2 * size - 1 })
  })

  it('counts an editor\'s photos against the space they fill, and holds them to it', async () => {
    await upload(editor, theirs)
    await upload(sam, theirs)
    await expect(upload(editor, theirs)).rejects.toThrow(ValidationError)
    expect(await storageRoom(db, sam.id)).toEqual({ used: 2 * size, limit: 2 * size })
  })

  it('says so for each file in a batch, and keeps the ones that fit', async () => {
    setStorageAllowance(2 * size + 1)
    const sent = await Promise.all([
      file('1.png'),
      file('big.png', { width: 400, height: 300, noisy: true }),
      file('2.png'),
      file('3.png'),
    ])
    const result = await addPhotosCommand(db, sam, storage(), theirs.id, sent.map(({ buffer, name }) => new File([buffer], name, { type: 'image/png' })), {}, { notify: false })

    // The big one doesn't fit after the first, the next small one still does, and then the space is full
    expect(result).toEqual({
      added: 2,
      failures: [
        { name: 'big.png', key: 'errors.storageQuota' },
        { name: '3.png', key: 'errors.storageQuota' },
      ],
    })
  })

  it('weighs a replaced photo by its new copies, and holds the new ones to the room', async () => {
    const photo = (await upload(sam, theirs))!
    await upload(sam, theirs)

    // Full, but the same weight again fits where the old copies were
    const same = (await replacePhoto(db, sam, storage(), photo.id, await file('again.png')))!
    expect(same.bytes).toBe(size)

    const before = onDisk(photo)
    await expect(replacePhoto(db, sam, storage(), photo.id, await file('big.png', { width: 400, height: 300, noisy: true }))).rejects.toMatchObject({ key: 'errors.storageQuota' })
    expect(onDisk(photo)).toBe(before)
    expect((await db.select({ bytes: photos.bytes }).from(photos).where(eq(photos.id, photo.id)))[0].bytes).toBe(size)

    // With room, the new weight is what's kept
    await setStorageLimit(db, a, sam.id, '1 GB')
    const big = (await replacePhoto(db, sam, storage(), photo.id, await file('big.png', { width: 400, height: 300, noisy: true })))!
    expect(big.bytes).toBe(onDisk(big))
    expect(big.bytes).toBeGreaterThan(size)
    expect((await storageRoom(db, sam.id)).used).toBe(big.bytes! + size)
  })

  it('counts a photo from before sizes were kept as nothing', async () => {
    await upload(sam, theirs)
    await db.insert(photos).values({
      tripId: theirs.id,
      position: 9,
      width: 4,
      height: 3,
    })

    expect(await storageRoom(db, sam.id)).toEqual({ used: size, limit: 2 * size })
    await upload(sam, theirs)
  })

  it('has no limit for me', async () => {
    setStorageAllowance(0)
    await upload(a, mine)
    await upload(a, mine)
    expect(await storageRoom(db, a.id)).toEqual({ used: 3 * size, limit: null })
  })

  it('lets me raise or lower one traveller\'s, and put it back', async () => {
    await upload(sam, theirs)
    await upload(sam, theirs)

    expect(await setStorageLimit(db, a, sam.id, String(3 * size))).toMatchObject({ storageLimit: 3 * size })
    await upload(sam, theirs)
    await expect(upload(sam, theirs)).rejects.toThrow(ValidationError)

    // Lowered under what they have, they keep it all and take nothing more
    expect(await setStorageLimit(db, a, sam.id, `${size} B`)).toMatchObject({ storageLimit: size })
    expect(await storageRoom(db, sam.id)).toEqual({ used: 3 * size, limit: size })
    await expect(upload(sam, theirs)).rejects.toThrow(ValidationError)

    expect(await setStorageLimit(db, a, sam.id, '1,5 GB')).toMatchObject({ storageLimit: 1.5 * 1024 ** 3 })
    await setStorageLimit(db, a, sam.id, ' ')
    expect(await storageRoom(db, sam.id)).toEqual({ used: 3 * size, limit: 2 * size })

    for (const value of ['-1', '2.5', 'lots', '5 PB'])
      await expect(setStorageLimit(db, a, sam.id, value)).rejects.toMatchObject({ key: 'errors.invalidStorageLimit' })
  })

  it('is mine alone to change, and never for an owner', async () => {
    expect(await setStorageLimit(db, sam, sam.id, '1000 GB')).toBeUndefined()
    expect(await setStorageLimit(db, editor, sam.id, '1000 GB')).toBeUndefined()
    expect(await setStorageLimit(db, a, a.id, '1 MB')).toBeUndefined()
    expect(await setStorageLimit(db, a, editor.id, '1 MB')).toBeUndefined()

    setSpacesMode('off')
    expect(await setStorageLimit(db, a, sam.id, '1000 GB')).toBeUndefined()

    expect((await db.select({ storageLimit: users.storageLimit }).from(users)).map(row => row.storageLimit)).toEqual([null, null, null])
  })

  it('shows me each space\'s usage on the travellers list', async () => {
    await upload(sam, theirs)
    await upload(a, mine)
    await setStorageLimit(db, a, sam.id, '10 MB')

    const { travellers } = await listTravellers(db, a)
    expect(travellers.map(row => [row.handle, row.storage])).toEqual([
      [
        'sam',
        { used: size, limit: 10 * 1024 ** 2 },
      ],
    ])
  })
})
