import type { Locale } from '#lib/i18n/index.ts'
import type { User } from '#lib/server/db/schema.ts'

// See https://svelte.dev/docs/kit/types#app.d.ts
// for information about these interfaces
declare global {
  namespace App {
    // interface Error {}
    interface Locals {
      user: User | null
      locale: Locale
    }
    // interface PageData {}
    // interface PageState {}
    // interface Platform {}
  }
}

export {}
