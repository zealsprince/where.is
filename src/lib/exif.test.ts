import { describe, expect, it } from 'vitest'
import { cameraName, coordinatesText, exposureText, offsetText, settingsText, sizeText, takenText } from './exif.ts'

// The tests write the no-break space between a number and its unit as a tilde
const nb = (text: string) => text.replaceAll('~', '\u00A0')

describe('cameraName', () => {
  it('leaves out a maker the model already names', () => {
    expect(cameraName({ make: 'Canon', model: 'Canon EOS R5' })).toBe('Canon EOS R5')
    expect(cameraName({ make: 'NIKON CORPORATION', model: 'NIKON Z 6' })).toBe('NIKON Z 6')
  })

  it('puts the maker in front of a model that doesn\'t', () => {
    expect(cameraName({ make: 'Apple', model: 'iPhone 15 Pro' })).toBe('Apple iPhone 15 Pro')
  })

  it('makes do with either alone', () => {
    expect(cameraName({ make: 'FUJIFILM' })).toBe('FUJIFILM')
    expect(cameraName({ model: 'X100V' })).toBe('X100V')
    expect(cameraName({})).toBeNull()
  })
})

describe('settingsText', () => {
  it('reads like the top of a camera', () => {
    expect(settingsText({
      focalLength: 6.765,
      focalLength35: 24,
      aperture: 1.78,
      exposure: 1 / 120,
      iso: 50,
    }))
      .toBe(nb('6.8~mm (24~mm), f/1.8, 1/120~s, ISO~50'))
  })

  it('leaves out the full frame length when it\'s the same', () => {
    expect(settingsText({ focalLength: 50, focalLength35: 50 })).toBe(nb('50~mm'))
  })

  it('says nothing when there\'s nothing', () => {
    expect(settingsText({})).toBeNull()
  })
})

describe('exposureText', () => {
  it('gives a fast shutter as a fraction and a slow one in seconds', () => {
    expect(exposureText(0.004)).toBe(nb('1/250~s'))
    expect(exposureText(2.5)).toBe(nb('2.5~s'))
  })
})

describe('coordinatesText', () => {
  it('names the hemispheres', () => {
    expect(coordinatesText(41.1496, -8.611)).toBe('41.14960° N, 8.61100° W')
    expect(coordinatesText(-33.8568, 151.2153)).toBe('33.85680° S, 151.21530° E')
  })
})

describe('sizeText', () => {
  it('gives the pixels, the format and the weight', () => {
    expect(sizeText({
      width: 4032,
      height: 3024,
      format: 'jpeg',
      bytes: 3_565_158,
    })).toBe(nb('4032~x~3024~px, 12.2~MP, JPEG, 3.4~MB'))
    expect(sizeText({ format: 'png', bytes: 2048 })).toBe(nb('PNG, 2~KB'))
    expect(sizeText({})).toBeNull()
  })
})

describe('offsetText', () => {
  it('says it the way a reader would', () => {
    expect(offsetText('+02:00')).toBe('UTC+2')
    expect(offsetText('-03:30')).toBe('UTC-3:30')
    expect(offsetText('+00:00')).toBe('UTC')
    expect(offsetText('nonsense')).toBeNull()
  })
})

describe('takenText', () => {
  it('shows the camera\'s clock as it read, with its offset', () => {
    expect(takenText('en', '2026-05-03T14:22:10.000Z', '+01:00')).toBe('May 3, 2026, 2:22 PM (UTC+1)')
    expect(takenText('de', '2026-05-03T14:22:10.000Z')).toBe('03.05.2026, 14:22')
  })
})
