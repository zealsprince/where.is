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
