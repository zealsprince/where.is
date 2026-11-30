import type { Locale } from '#lib/i18n/index.ts'
import type { View } from '#lib/server/auth/preview.ts'
import type { User } from '#lib/server/db/schema.ts'
import type { Theme } from '#lib/theme.ts'

// See https://svelte.dev/docs/kit/types#app.d.ts
// for information about these interfaces
declare global {
  namespace App {
    // interface Error {}
    interface Locals {
      user: User | null
      locale: Locale
      // Set while I'm looking at the site as a guest or a visitor. user is then who I'm standing in for
      viewingAs: View | null
      // Null leaves light or dark to the reader's system
      theme: Theme | null
    }
    // interface PageData {}
    // interface PageState {}
    // interface Platform {}
  }
}

export {}
