// Who sees a trip or a Someday place. Kept out of the server code so pages can offer the same choices
export const VISIBILITIES = ['public', 'guests', 'private'] as const

// A photo is only ever held back further than its trip, so there's no public among these
export const PHOTO_VISIBILITIES = ['guests', 'private'] as const

// What someone put on a trip is to it: there with me, or there and adding to it too
export const MEMBER_KINDS = ['companion', 'editor'] as const
