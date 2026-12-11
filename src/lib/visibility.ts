// Who sees a trip or a Someday place. Kept out of the server code so pages can offer the same choices
export const VISIBILITIES = ['public', 'guests', 'private'] as const

export type Visibility = (typeof VISIBILITIES)[number]

// A space's own settings when its owner hasn't touched them, which is how the site always behaved: home for guests,
// the Someday list for everyone
export const HOMES_UNSET: Visibility = 'guests'
export const SOMEDAY_UNSET: Visibility = 'public'

// Each choice shows to a subset of whoever the one before it shows to, so the narrower of two is the later one
export function narrower(a: Visibility, b: Visibility): Visibility {
  return VISIBILITIES.indexOf(a) >= VISIBILITIES.indexOf(b)
    ? a
    : b
}

// A photo is only ever held back further than its trip, so there's no public among these
export const PHOTO_VISIBILITIES = ['guests', 'private'] as const

// What someone put on a trip is to it: there with me, there and adding to it too, or running it with me
export const MEMBER_KINDS = ['companion', 'editor', 'coowner'] as const
