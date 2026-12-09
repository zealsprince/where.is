import type { Column, SQL } from 'drizzle-orm'
import type { Db } from './db/client.ts'
import type { User } from './db/schema.ts'
import type { Actor, Viewer } from './policy.ts'
import { and, asc, eq, isNotNull, ne, sql } from 'drizzle-orm'
import { isHandle, normalizeHandle, spaceParam } from '../spaces.ts'
import { users } from './db/schema.ts'
import { canAskForSpace, canManageTravellers, canOpenSpace, canRenameSpace, canWithdrawSpaceRequest, isSiteOwner, siteOwners, spaceAt, spaceHolders } from './policy.ts'
import { ValidationError } from './trips.ts'

type Querier = Pick<Db, 'select'>

// Whose pages these are. Mine have no handle and sit at the site's root, a traveller's sit under /@handle
export interface Space {
  owner: User
  handle: string | null
}

// The space an address names, or null for one that isn't there or isn't open: a handle nobody has, a space taken
// away, or any /@handle at all while spaces are off. Each of those is the same 404
export async function spaceOf(db: Querier, param: string | undefined): Promise<Space | null> {
  if (!param) {
    const [owner] = await db.select().from(users).where(siteOwners()).orderBy(asc(users.id)).limit(1)
    return owner
      ? { owner, handle: null }
      : null
  }

  const handle = normalizeHandle(param)
  const [owner] = await db.select().from(users).where(spaceAt(handle))
  return owner
    ? { owner, handle }
    : null
}

// The space a path on the site is in, /@handle/... or anywhere else for mine. A handle that isn't open falls back to
// mine, the same as a path with no handle
export async function spaceOfPath(db: Querier, path: string | null) {
  const param = path?.match(/^\/(@[^/?#]+)/)?.[1]
  return (param && await spaceOf(db, param)) || spaceOf(db, undefined)
}

// Rows of this space. Mine is whatever the site's owner keeps, a traveller's is theirs alone
export function inSpace(space: Space, ownerId: Column): SQL {
  return space.handle === null
    ? sql`${ownerId} in (select ${users.id} from ${users} where ${siteOwners()})`
    : eq(ownerId, space.owner.id)
}

// What resolve() takes for the [[space]] part of an address: nothing for mine, @handle for a traveller's
export function spaceParamOf(handle: string | null) {
  return handle === null
    ? undefined
    : spaceParam(handle)
}

// The address of whoever keeps a row, for sending a reader who came in through the wrong space to the right one
export async function spaceParamFor(db: Querier, ownerId: number) {
  const [owner] = await db.select({ id: users.id, role: users.role, handle: users.handle }).from(users).where(eq(users.id, ownerId))
  return owner && !isSiteOwner(owner)
    ? spaceParamOf(owner.handle)
    : undefined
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

// ── Mine to hand out ──

// Everyone who has a space, had one or asked for one, and everyone signed up who could be given one
export async function listTravellers(db: Querier, actor: Actor) {
  if (!canManageTravellers(actor))
    return { travellers: [], others: [] }

  const everyone = await db.select({
    id: users.id,
    email: users.email,
    name: users.name,
    handle: users.handle,
    space: users.space,
  }).from(users).where(spaceHolders()).orderBy(asc(users.email))

  return {
    travellers: everyone.filter(user => user.space !== null),
    others: everyone.filter(user => user.space === null),
  }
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
