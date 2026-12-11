import type { MessageKey } from './i18n/index.ts'

// Remembers that a visitor who isn't signed in has read the letter that says what this site is. A guest's account
// remembers it instead, so it stays read on every device they sign in on
export const LETTER_COOKIE = 'letter'
export const LETTER_MAX_AGE = 60 * 60 * 24 * 365 * 2

// What the letter may tell this reader about the map, as the space page found it for them
export interface LetterPromises {
  pin: boolean
  someday: boolean
}

// The letter's paragraph about the map, as whole sentences. Each one stands in both languages on its own, so nothing
// gets joined in the middle of a sentence
export function mapSentences({ pin, someday }: LetterPromises): MessageKey[] {
  return [
    ...pin
      ? ['letter.pin' as const]
      : [],
    someday
      ? 'letter.tripsSomeday'
      : 'letter.trips',
  ]
}
