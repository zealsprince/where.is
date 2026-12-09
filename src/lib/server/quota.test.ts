import type { Db } from './db/client.ts'
import type { Trip, User } from './db/schema.ts'
import { mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { count, eq } from 'drizzle-orm'
import sharp from 'sharp'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { addPhotosCommand } from './commands.ts'
import { photos, users } from './db/schema.ts'
import { testDb, testGuest, testOwner, testTraveller } from './db/testing.ts'
import { setMember } from './members.ts'
import { addPhoto, photoRoom } from './photos.ts'
import { setPhotoAllowance, setSpacesMode } from './policy.ts'
import { listTravellers, setPhotoLimit } from './spaces.ts'
import { createLocalStorage } from './storage/client.ts'
import { createTrip, ValidationError } from './trips.ts'

vi.mock('$app/env/private', () => ({
  ORIGIN: 'https://where.example',
  OWNER_EMAIL: 'owner@example.com',
  RESEND_API_KEY: undefined,
  ORS_API_KEY: undefined,
  EMAIL_FROM: 'test@example.com',
}))

// How many photos a space holds. Me, A, with no limit, and Sam, a traveller, under an allowance of two

let db: Db
let root: string
let a: User
let sam: User
let editor: User
let mine: Trip
let theirs: Trip

const storage = () => createLocalStorage(root)

async function file() {
  return {
    buffer: await sharp({
      create: {
        width: 40,
        height: 30,
        channels: 3,
        background: '#4a7',
      },
    }).png().toBuffer(),
    type: 'image/png',
    name: 'a.png',
  }
}

const upload = async (actor: User, trip: Trip) => addPhoto(db, actor, storage(), trip.id, await file())

async function photosOn(trip: Trip) {
  return (await db.select({
    total: count(),
  }).from(photos).where(eq(photos.tripId, trip.id)))[0].total
}

const files = () => readdirSync(root, { recursive: true }).map(String).filter(path => path.includes('.')).length

beforeEach(async () => {
  db = await testDb()
  root = mkdtempSync(join(tmpdir(), 'quota-'))
  setSpacesMode('invite')
  setPhotoAllowance(2)

  a = await testOwner(db, 'a@example.com')
  sam = await testTraveller(db, 'sam@example.com', 'sam')
  editor = await testGuest(db, sam.id, 'editor@example.com')
  mine = await createTrip(db, a, { title: 'Mine', startDate: '2026-01-01' })
  theirs = await createTrip(db, sam, { title: 'Sam\'s', startDate: '2026-02-01' })
  await setMember(db, sam, theirs.id, editor.id, 'editor')
})

afterEach(() => {
  rmSync(root, { recursive: true, force: true })
  setSpacesMode('off')
  setPhotoAllowance(500)
})

describe('a space\'s room for photos', () => {
  it('takes photos up to the allowance and turns the next away, leaving no row or file behind', async () => {
    await upload(sam, theirs)
    await upload(sam, theirs)
    expect(await photoRoom(db, sam.id)).toEqual({ used: 2, limit: 2 })

    const filesBefore = files()
    await expect(upload(sam, theirs)).rejects.toMatchObject({ key: 'errors.photoQuota' })
    expect(await photosOn(theirs)).toBe(2)
    expect(files()).toBe(filesBefore)
  })

  it('counts an editor\'s photos against the space they fill, and holds them to it', async () => {
    await upload(editor, theirs)
    await upload(sam, theirs)
    await expect(upload(editor, theirs)).rejects.toThrow(ValidationError)
    expect(await photoRoom(db, sam.id)).toEqual({ used: 2, limit: 2 })
  })

  it('says so for each file in a batch, and keeps the ones that fit', async () => {
    const files = await Promise.all([1, 2, 3].map(async (index) => {
      const { buffer } = await file()
      return new File([buffer], `${index}.png`, { type: 'image/png' })
    }))
    const result = await addPhotosCommand(db, sam, storage(), theirs.id, files, {}, { notify: false })
    expect(result).toEqual({
      added: 2,
      failures: [
        { name: '3.png', key: 'errors.photoQuota' },
      ],
    })
  })

  it('has no limit for me', async () => {
    setPhotoAllowance(0)
    await upload(a, mine)
    await upload(a, mine)
    await upload(a, mine)
    expect(await photoRoom(db, a.id)).toEqual({ used: 3, limit: null })
  })

  it('lets me raise or lower one traveller\'s, and put it back', async () => {
    await upload(sam, theirs)
    await upload(sam, theirs)

    expect(await setPhotoLimit(db, a, sam.id, '3')).toMatchObject({ photoLimit: 3 })
    await upload(sam, theirs)
    await expect(upload(sam, theirs)).rejects.toThrow(ValidationError)

    // Lowered under what they have, they keep it all and take nothing more
    await setPhotoLimit(db, a, sam.id, '1')
    expect(await photoRoom(db, sam.id)).toEqual({ used: 3, limit: 1 })
    await expect(upload(sam, theirs)).rejects.toThrow(ValidationError)

    await setPhotoLimit(db, a, sam.id, ' ')
    expect(await photoRoom(db, sam.id)).toEqual({ used: 3, limit: 2 })

    await expect(setPhotoLimit(db, a, sam.id, '-1')).rejects.toMatchObject({ key: 'errors.invalidPhotoLimit' })
    await expect(setPhotoLimit(db, a, sam.id, '2.5')).rejects.toMatchObject({ key: 'errors.invalidPhotoLimit' })
  })

  it('is mine alone to change, and never for an owner', async () => {
    expect(await setPhotoLimit(db, sam, sam.id, '1000')).toBeUndefined()
    expect(await setPhotoLimit(db, editor, sam.id, '1000')).toBeUndefined()
    expect(await setPhotoLimit(db, a, a.id, '1')).toBeUndefined()
    expect(await setPhotoLimit(db, a, editor.id, '1')).toBeUndefined()

    setSpacesMode('off')
    expect(await setPhotoLimit(db, a, sam.id, '1000')).toBeUndefined()

    expect((await db.select({ photoLimit: users.photoLimit }).from(users)).map(row => row.photoLimit)).toEqual([null, null, null])
  })

  it('shows me each space\'s usage on the travellers list', async () => {
    await upload(sam, theirs)
    await upload(a, mine)
    await setPhotoLimit(db, a, sam.id, '10')

    const { travellers } = await listTravellers(db, a)
    expect(travellers.map(row => [row.handle, row.photos])).toEqual([
      [
        'sam',
        { used: 1, limit: 10 },
      ],
    ])
  })
})
