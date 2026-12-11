import type { Column, SQL } from 'drizzle-orm'
import type { Visibility } from '../visibility.ts'
import type { Db } from './db/client.ts'
import type { User } from './db/schema.ts'
import type { Actor, Viewer } from './policy.ts'
import type { Storage } from './storage/client.ts'
import { and, asc, eq, inArray, isNotNull, ne, or, sql } from 'drizzle-orm'
import { parseBytes } from '../bytes.ts'
import { isHandle, normalizeHandle, spaceParam } from '../spaces.ts'
import { VISIBILITIES } from '../visibility.ts'
import { accessRequests, apiKeys, destinations, guests, homes, invites, photos, subscriptions, suggestions, trips, users } from './db/schema.ts'
import { bytesUsed, photoKey, VARIANTS } from './photos.ts'
import { canAskForSpace, canManageTravellers, canOpenSpace, canRenameSpace, canRunSite, canWithdrawSpaceRequest, hasSpaceSettings, isSiteOwner, landingShown, openSpaces, sharesSite, siteOwners, spaceAt, spaceHolders, spacesDeletableBy, storageLimitOf } from './policy.ts'
import { followsAll, followsEverything } from './subscriptions.ts'
import { ValidationError } from './trips.ts'

type Querier = Pick<Db, 'select'>

// Whose pages these are. A traveller's sit under /@handle. Mine sit at the site's root with no handle, or under my
// own /@handle once the root is the site's landing page
export interface Space {
  owner: User
  handle: string | null
}

// My space, wherever it lives right now
export async function siteSpace(db: Querier): Promise<Space | null> {
  const [owner] = await db.select().from(users).where(siteOwners()).orderBy(asc(users.id)).limit(1)
  if (!owner)
    return null

  return {
    owner,
    handle: landingShown(owner)
      ? owner.handle
      : null,
  }
}

// Where my space went once the root became the landing, as resolve() takes it, for an old address to be sent on to.
// Undefined while it's still at the root
export async function movedSpaceParam(db: Querier) {
  const site = await siteSpace(db)
  return site?.handle
    ? spaceParam(site.handle)
    : undefined
}

// The space an address names, or null for one that isn't there or isn't open: a handle nobody has, a space taken
// away, or any /@handle at all while spaces are off. Each of those is the same 404. The root is null too once it's
// the landing, which isn't anyone's space
export async function spaceOf(db: Querier, param: string | undefined): Promise<Space | null> {
  if (!param) {
    const site = await siteSpace(db)
    return site?.handle === null
      ? site
      : null
  }

  const handle = normalizeHandle(param)
  const [owner] = await db.select().from(users).where(spaceAt(handle))
  return owner
    ? { owner, handle }
    : null
}

// The space a path on the site is in, /@handle/... or anywhere else for mine. A handle that isn't open falls back to
// mine, the same as a path with no handle, and so does the landing
export async function spaceOfPath(db: Querier, path: string | null) {
  const param = path?.match(/^\/(@[^/?#]+)/)?.[1]
  return (param && await spaceOf(db, param)) || siteSpace(db)
}

// Rows of this space. Mine is whatever the site's owner keeps, wherever it lives. A traveller's is theirs alone
export function inSpace(space: Space, ownerId: Column): SQL {
  return isSiteOwner(space.owner)
    ? sql`${ownerId} in (select ${users.id} from ${users} where ${siteOwners()})`
    : eq(ownerId, space.owner.id)
}

// Whose space a page is in, for the page to say so and keep its links inside it. Null on a site that's mine alone,
// where the pages speak as me. With spaces on every space is named, mine too, even before it has a handle
export function spaceShown(space: Space) {
  return space.handle === null && !sharesSite()
    ? null
    : { handle: space.handle, name: space.owner.name }
}

// The spaces a reader could hear everything from, and whether they do: mine, and each open traveller's they're a guest
// of or already follow. Never their own. Under off that's mine alone, as it always was
export async function followableSpaces(db: Querier, reader: Actor) {
  const site = await siteSpace(db)
  const travellers = await db.select().from(users).where(and(
    openSpaces(),
    ne(users.id, reader.id),
    or(
      sql`${users.id} in (select ${guests.ownerId} from ${guests} where ${guests.guestId} = ${reader.id})`,
      sql`${users.id} in (select ${subscriptions.spaceId} from ${subscriptions} where ${subscriptions.userId} = ${reader.id} and ${followsAll()})`,
    ),
  )).orderBy(asc(users.handle))

  const spaces = [
    ...site && site.owner.id !== reader.id
      ? [site]
      : [],
    ...travellers.map(owner => ({ owner, handle: owner.handle })),
  ]
  return Promise.all(spaces.map(async space => ({
    handle: space.handle,
    name: space.owner.name,
    following: await followsEverything(db, reader.id, space.owner.id),
  })))
}

// What resolve() takes for the [[space]] part of an address: nothing for mine, @handle for a traveller's
export function spaceParamOf(handle: string | null) {
  return handle === null
    ? undefined
    : spaceParam(handle)
}

// Mine is at the root until the landing takes it, and then at my handle like everyone else's
function ownerSpaceParam(owner: Pick<User, 'id' | 'role' | 'handle'> | undefined) {
  if (!owner || (isSiteOwner(owner) && !landingShown(owner)))
    return undefined

  return spaceParamOf(owner.handle)
}

// The address of whoever keeps a row
export async function spaceParamFor(db: Querier, ownerId: number) {
  const [owner] = await db.select({ id: users.id, role: users.role, handle: users.handle }).from(users).where(eq(users.id, ownerId))
  return ownerSpaceParam(owner)
}

// The same for each of these owners at once, for a list of trips from more than one space. A slug only means a trip
// inside its owner's space, so every link to one carries that space
export async function spaceParamsFor(db: Querier, ownerIds: number[]) {
  const owners = ownerIds.length
    ? await db.select({ id: users.id, role: users.role, handle: users.handle }).from(users).where(inArray(users.id, [
        ...new Set(ownerIds),
      ]))
    : []
  const byId = new Map(owners.map(owner => [owner.id, owner]))
  return (ownerId: number | null) => ownerId === null
    ? undefined
    : ownerSpaceParam(byId.get(ownerId))
}

// The same as a path to land on after signing in, null for mine, which is where a sign-in lands anyway
export async function spacePathFor(db: Querier, ownerId: number) {
  const param = await spaceParamFor(db, ownerId)
  return param
    ? `/${param}`
    : null
}

// ── Handles ──

async function freeHandle(db: Querier, value: string, userId: number) {
  const handle = normalizeHandle(value)
  if (!isHandle(handle))
    throw new ValidationError('errors.handleInvalid')

  // A handle once given stays with that person, space open or not, so an old link never lands on someone new
  if ((await db.select({ id: users.id }).from(users).where(and(eq(users.handle, handle), ne(users.id, userId))))[0])
    throw new ValidationError('errors.handleTaken')

  return handle
}

async function setSpace(db: Db, userId: number, change: Pick<User, 'handle' | 'space'>, from?: SQL) {
  return (await db.update(users)
    .set(change)
    .where(and(eq(users.id, userId), spaceHolders(), from))
    .returning())[0]
}

// ── Getting one ──

export async function askForSpace(db: Db, user: Viewer, value: string) {
  if (!canAskForSpace(user))
    return undefined

  return db.transaction(async (tx) => {
    const handle = await freeHandle(tx, value, user.id)
    return setSpace(tx, user.id, { handle, space: 'requested' }, sql`${users.space} is null`)
  })
}

export async function openSpace(db: Db, user: Viewer, value: string) {
  if (!canOpenSpace(user))
    return undefined

  return db.transaction(async (tx) => {
    const handle = await freeHandle(tx, value, user.id)
    return setSpace(tx, user.id, { handle, space: 'active' }, sql`${users.space} is null`)
  })
}

// Taking a request back frees the handle it held
export async function withdrawSpaceRequest(db: Db, user: Viewer) {
  if (!canWithdrawSpaceRequest(user))
    return undefined

  return setSpace(db, user.id, { handle: null, space: null }, eq(users.space, 'requested'))
}

export async function renameSpace(db: Db, user: Viewer, value: string) {
  if (!canRenameSpace(user))
    return undefined

  return db.transaction(async (tx) => {
    const handle = await freeHandle(tx, value, user.id)
    return setSpace(tx, user.id, { handle, space: 'active' }, eq(users.space, 'active'))
  })
}

// Who sees my home and my Someday list. Only ever my own row, so one space's settings never reach another's
export async function setSpaceVisibility(db: Db, user: Viewer, input: { homes: string, someday: string }) {
  if (!hasSpaceSettings(user))
    return undefined

  const homes = input.homes as Visibility
  const someday = input.someday as Visibility
  if (!VISIBILITIES.includes(homes) || !VISIBILITIES.includes(someday))
    throw new ValidationError('errors.invalidVisibility')

  return (await db.update(users)
    .set({ homesVisibility: homes, somedayVisibility: someday })
    .where(eq(users.id, user.id))
    .returning({ id: users.id }))[0]
}

// ── My own handle ──

// The handle my space moves to, which turns the root into the landing. Empty takes it back, and my space returns to
// the root. The rules are a traveller's: the same pattern, none of the reserved words, nobody else's
export async function setSiteHandle(db: Db, actor: Actor, value: string) {
  if (!canRunSite(actor))
    return undefined

  return db.transaction(async (tx) => {
    const handle = value.trim() === ''
      ? null
      : await freeHandle(tx, value, actor.id)

    return (await tx.update(users)
      .set({ handle })
      .where(and(eq(users.id, actor.id), siteOwners()))
      .returning())[0]
  })
}

// ── Mine to hand out ──

// Everyone who has a space, had one or asked for one, and everyone signed up who could be given one
export async function listTravellers(db: Querier, actor: Actor) {
  if (!canManageTravellers(actor))
    return { travellers: [], others: [] }

  const everyone = await db.select({
    id: users.id,
    role: users.role,
    email: users.email,
    name: users.name,
    handle: users.handle,
    space: users.space,
    storageLimit: users.storageLimit,
    signedUpAt: users.signedUpAt,
  }).from(users).where(spaceHolders()).orderBy(asc(users.email))

  // How full each space is, in one pass over the photos of everyone listed
  const ids = everyone.filter(user => user.space !== null).map(user => user.id)
  const used = new Map(ids.length
    ? (await db.select({
        ownerId: trips.ownerId,
        used: bytesUsed(),
      })
        .from(photos)
        .innerJoin(trips, eq(trips.id, photos.tripId))
        .where(inArray(trips.ownerId, ids))
        .groupBy(trips.ownerId))
        .map(row => [row.ownerId, row.used])
    : [])

  return {
    travellers: everyone.filter(user => user.space !== null).map(user => ({
      ...user,
      storage: {
        used: used.get(user.id) ?? 0,
        limit: storageLimitOf(user),
      },
    })),
    others: everyone.filter(user => user.space === null),
  }
}

// How many bytes one traveller's space may fill, written like 2 GB. Empty puts them back on SPACE_STORAGE_LIMIT. A
// space already past a lower limit keeps what it has and takes nothing more
export async function setStorageLimit(db: Db, actor: Actor, userId: number, value: string) {
  if (!canManageTravellers(actor))
    return undefined

  const text = value.trim()
  const limit = text === ''
    ? null
    : parseBytes(text)
  if (text !== '' && limit === null)
    throw new ValidationError('errors.invalidStorageLimit')

  return (await db.update(users)
    .set({ storageLimit: limit })
    .where(and(eq(users.id, userId), spaceHolders(), isNotNull(users.space)))
    .returning())[0]
}

export async function giveSpace(db: Db, actor: Actor, userId: number, value: string) {
  if (!canManageTravellers(actor))
    return undefined

  return db.transaction(async (tx) => {
    const handle = await freeHandle(tx, value, userId)
    return setSpace(tx, userId, { handle, space: 'active' })
  })
}

// A request let through, with the handle they asked for
export async function approveSpace(db: Db, actor: Actor, userId: number) {
  if (!canManageTravellers(actor))
    return undefined

  return (await db.update(users)
    .set({ space: 'active' })
    .where(and(eq(users.id, userId), spaceHolders(), eq(users.space, 'requested'), isNotNull(users.handle)))
    .returning())[0]
}

// Turned down, they're back to having asked for nothing, and the handle is free again
export async function denySpace(db: Db, actor: Actor, userId: number) {
  if (!canManageTravellers(actor))
    return undefined

  return setSpace(db, userId, { handle: null, space: null }, eq(users.space, 'requested'))
}

// Taken away, the space is shut and everything in it stays. The handle stays theirs, for when I give it back
export async function closeSpace(db: Db, actor: Actor, userId: number) {
  if (!canManageTravellers(actor))
    return undefined

  return (await db.update(users)
    .set({ space: 'closed' })
    .where(and(eq(users.id, userId), spaceHolders(), eq(users.space, 'active')))
    .returning())[0]
}

export async function reopenSpace(db: Db, actor: Actor, userId: number) {
  if (!canManageTravellers(actor))
    return undefined

  return (await db.update(users)
    .set({ space: 'active' })
    .where(and(eq(users.id, userId), spaceHolders(), eq(users.space, 'closed'), isNotNull(users.handle)))
    .returning())[0]
}

// ── Deleting one ──

// Everything in a space, for good: its trips with all that hangs off them, its Someday places and homes, the guests it
// let in, its invites, the requests and suggestions put to it, its API keys and everyone's follow of all of it. The account stays, an ordinary guest
// again, and keeps its handle the way a space taken away does, so an old link never lands on someone new.
// The handle has to be typed back as the confirmation. Undefined when the policy says no, which reads the same as
// nobody being there. A handle that doesn't match is a ValidationError, said only to someone the policy let through
export async function deleteSpace(db: Db, actor: Actor, storage: Storage, userId: number, typed: string) {
  // Every statement names its rows through this, not through an id I looked up, so none of them can reach a row
  // outside a space this actor may delete. It stops matching once the user row is put back to no space, so that goes last
  const doomed = sql`(select ${users.id} from ${users} where ${and(eq(users.id, userId), spacesDeletableBy(actor))})`
  const theirs = (column: Column) => sql`${column} in ${doomed}`

  const deleted = await db.transaction(async (tx) => {
    const [target] = await tx.select({ id: users.id, handle: users.handle }).from(users).where(theirs(users.id))
    if (!target?.handle)
      return undefined

    if (normalizeHandle(typed) !== target.handle)
      throw new ValidationError('errors.handleMismatch')

    const files = await tx.select({ id: photos.id, tripId: photos.tripId, hdr: photos.hdr })
      .from(photos)
      .where(sql`${photos.tripId} in (select ${trips.id} from ${trips} where ${theirs(trips.ownerId)})`)

    await tx.delete(subscriptions).where(theirs(subscriptions.spaceId))
    await tx.delete(suggestions).where(theirs(suggestions.ownerId))
    await tx.delete(accessRequests).where(theirs(accessRequests.ownerId))
    await tx.delete(invites).where(theirs(invites.createdBy))
    await tx.delete(guests).where(theirs(guests.ownerId))
    await tx.delete(apiKeys).where(theirs(apiKeys.userId))

    // Places first, so a planned one never holds up its trip. The trips take their stops, legs, day trips, pins,
    // entries, photo rows, members, follows and queued postcards with them through the cascade
    await tx.delete(destinations).where(theirs(destinations.ownerId))
    await tx.delete(trips).where(theirs(trips.ownerId))
    await tx.delete(homes).where(theirs(homes.ownerId))

    await tx.update(users).set({ space: null, storageLimit: null }).where(theirs(users.id))
    return { id: target.id, handle: target.handle, files }
  })
  if (!deleted)
    return undefined

  // Storage is slow outside I/O, so the files go once the rows are gone for certain. A file left behind by a failure
  // here is only dead weight: nothing points at it any more
  try {
    await storage.delete(deleted.files.flatMap(photo => VARIANTS.map(variant => photoKey(photo, variant))))
  }
  catch (problem) {
    console.error(`[spaces] the photo files of @${deleted.handle} didn't all go:`, problem)
  }

  return { id: deleted.id, handle: deleted.handle, photos: deleted.files.length }
}
