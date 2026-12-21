import type { Locale, MessageKey } from '#lib/i18n/index.ts'
import { fail } from '@sveltejs/kit'
import { createT } from '#lib/i18n/index.ts'
import { ValidationError } from './trips.ts'

export function fields<Name extends string>(form: FormData, names: readonly Name[]) {
  return Object.fromEntries(names.map(name => [
    name,
    String(form.get(name) ?? ''),
  ])) as Record<Name, string>
}

// Where dragged or uploaded photos go: ahead of the photo in before, or at the end when it's blank. An entryId field
// moves them onto that entry, blank takes them off theirs, and no field at all leaves each where it was
export function placement(form: FormData) {
  const before = String(form.get('before') ?? '')
  const entryId = form.get('entryId')

  return {
    before: before
      ? Number(before)
      : null,
    entryId: entryId === null
      ? undefined
      : entryId === ''
        ? null
        : Number(entryId),
  }
}

// Runs a write and turns a ValidationError into a 400 that carries the submitted values back to the form
export async function attempt<Values extends Record<string, string>, Result>(
  locale: Locale,
  scope: string,
  values: Values,
  write: () => Result | Promise<Result>,
) {
  try {
    return {
      ok: true as const,
      result: await write(),
    }
  }
  catch (error) {
    if (!(error instanceof ValidationError))
      throw error
    return {
      ok: false as const,
      failure: fail(400, {
        scope,
        error: createT(locale)(error.key, error.params),
        ...values,
      }),
    }
  }
}

// What a form action answers when the row it was asked about isn't there, for the form under that scope to show
export function notFound(locale: Locale, scope: string, key: MessageKey) {
  return fail(404, {
    scope,
    error: createT(locale)(key),
  })
}

// A write that comes back empty when the policy says no, as most of the space and handle writes do. Empty reads as a
// 403 under the form's scope, carrying the values back like a validation error would
export async function savedOrRefused<Values extends Record<string, string>>(
  locale: Locale,
  scope: string,
  values: Values,
  write: () => Promise<unknown>,
) {
  const done = await attempt(locale, scope, values, write)
  if (!done.ok)
    return done.failure

  if (!done.result) {
    return fail(403, {
      scope,
      ...values,
      error: createT(locale)('errors.spaceRefused'),
    })
  }

  return { scope, saved: true }
}
