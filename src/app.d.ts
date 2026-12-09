import type { Locale } from '#lib/i18n/index.ts'
import type { View } from '#lib/server/auth/preview.ts'
import type { User } from '#lib/server/db/schema.ts'
import type { Theme } from '#lib/theme.ts'
import type { PageData as Passport } from './routes/me/$types'

// See https://svelte.dev/docs/kit/types#app.d.ts
// for information about these interfaces
declare global {
  namespace App {
    // interface Error {}
    interface Locals {
      // standIn is set while I look at the site as one of my guests, see preview.ts
      user: (User & { standIn?: boolean }) | null
      locale: Locale
      // Set while I'm looking at the site as a guest or a visitor. user is then who I'm standing in for
      viewingAs: View | null
      // Light unless the reader has asked for dark
      theme: Theme
    }
    // interface PageData {}
    interface PageState {
      // What /me loaded, while the passport is held up over another page
      passport?: Passport
    }
    // interface Platform {}
  }
}

export {}
