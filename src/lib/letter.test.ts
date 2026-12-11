import { describe, expect, it } from 'vitest'
import { createT } from './i18n/index.ts'
import { mapSentences } from './letter.ts'

// The letter's paragraph about the map, as each language reads it
function paragraph(locale: 'en' | 'de', promises: { pin: boolean, someday: boolean }) {
  const t = createT(locale)
  return mapSentences(promises).map(key => t(key)).join(' ')
}

describe('the letter\'s paragraph about the map', () => {
  it('leaves the gold pin out when there\'s no home on file, or it\'s hidden from this reader', () => {
    expect(paragraph('en', { pin: false, someday: true })).toBe('Pick a trip in the list to follow it stop by stop, and further down are the places I mean to get to someday.')
    expect(paragraph('de', { pin: false, someday: true })).toBe('Such dir eine Reise in der Liste aus, um ihr Halt für Halt zu folgen, und weiter unten stehen die Orte, an die ich irgendwann mal will.')
  })

  it('names home as the gold pin when this reader may see it', () => {
    expect(paragraph('en', { pin: true, someday: true })).toBe('The gold pin on the map is my home, and it\'s there whenever I\'m not away. Pick a trip in the list to follow it stop by stop, and further down are the places I mean to get to someday.')
    expect(paragraph('de', { pin: true, someday: true })).toBe('Die goldene Nadel auf der Karte ist mein Zuhause, und sie steckt dort, wann immer ich nicht unterwegs bin. Such dir eine Reise in der Liste aus, um ihr Halt für Halt zu folgen, und weiter unten stehen die Orte, an die ich irgendwann mal will.')
  })

  it('promises no Someday list when nothing on it shows to this reader', () => {
    expect(paragraph('en', { pin: true, someday: false })).toBe('The gold pin on the map is my home, and it\'s there whenever I\'m not away. Pick a trip in the list to follow it stop by stop.')
    expect(paragraph('de', { pin: false, someday: false })).toBe('Such dir eine Reise in der Liste aus, um ihr Halt für Halt zu folgen.')
  })
})
