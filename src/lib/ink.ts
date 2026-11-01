import type { Attachment } from 'svelte/attachments'

// FNV-1a over the text, so a stamp lands on the same patch of grunge on every visit and its neighbours land elsewhere
export function grainSpot(text: string) {
  let hash = 2166136261
  for (const char of text)
    hash = Math.imul(hash ^ char.codePointAt(0)!, 16777619)

  const spread = hash >>> 0
  return { x: spread % 101, y: (spread >>> 8) % 101 }
}

// Reads the text once it's in the DOM, the server render keeps the centred default until then
export function inked(seed?: string): Attachment<HTMLElement> {
  return (node) => {
    const { x, y } = grainSpot(seed ?? node.textContent ?? '')
    node.style.setProperty('--grain-x', `${x}%`)
    node.style.setProperty('--grain-y', `${y}%`)
  }
}
