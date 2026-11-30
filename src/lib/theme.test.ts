import { describe, expect, it } from 'vitest'
import { cssColor, isTheme } from './theme.ts'

function styles(values: Record<string, string>) {
  return ({
    getPropertyValue: (name: string) => values[name] ?? '',
  }) as CSSStyleDeclaration
}

describe('isTheme', () => {
  it('knows the two themes and nothing else', () => {
    expect(isTheme('light')).toBe(true)
    expect(isTheme('dark')).toBe(true)
    expect(isTheme('auto')).toBe(false)
    expect(isTheme(null)).toBe(false)
  })
})

describe('cssColor', () => {
  it('passes a plain colour through', () => {
    expect(cssColor(styles({}), '#b5402f')).toBe('#b5402f')
  })

  it('reads the property a reference points at', () => {
    expect(cssColor(styles({ '--trip-teal': ' #6fb8bd ' }), 'var(--trip-teal, #2c6e73)')).toBe('#6fb8bd')
    expect(cssColor(styles({ '--stamp': '#e2705b' }), 'var(--stamp)')).toBe('#e2705b')
  })

  it('falls back when the property is empty, and to the reference itself when there is nothing else', () => {
    expect(cssColor(styles({}), 'var(--trip-teal, #2c6e73)')).toBe('#2c6e73')
    expect(cssColor(styles({}), 'var(--stamp)')).toBe('var(--stamp)')
  })
})
