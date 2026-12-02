import { resolve } from '$app/paths'

export function photoUrl(id: number, variant: 'large' | 'thumb') {
  return resolve('/photos/[id]/[variant]', {
    id: String(id),
    variant,
  })
}

// Thumbs fit inside 480x480, so the size attributes scale down from the stored large dimensions
export function thumbSize(photo: { width: number, height: number }) {
  const scale = Math.min(1, 480 / Math.max(photo.width, photo.height))
  return {
    width: Math.round(photo.width * scale),
    height: Math.round(photo.height * scale),
  }
}

// A trip's photos gathered under the entries they go with, in the trip's order. index is the photo's place in the
// whole list, which is what the viewer opens at
export function photosByEntry<Photo extends { entryId: number | null }>(photos: readonly Photo[]) {
  const byEntry = new Map<number, (Photo & { index: number })[]>()
  photos.forEach((photo, index) => {
    if (photo.entryId !== null) {
      byEntry.set(photo.entryId, [
        ...byEntry.get(photo.entryId) ?? [],
        { ...photo, index },
      ])
    }
  })
  return byEntry
}
