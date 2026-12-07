// Remembers that a visitor who isn't signed in has read the letter that says what this site is. A guest's account
// remembers it instead, so it stays read on every device they sign in on
export const LETTER_COOKIE = 'letter'
export const LETTER_MAX_AGE = 60 * 60 * 24 * 365 * 2
