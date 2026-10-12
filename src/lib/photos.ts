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
