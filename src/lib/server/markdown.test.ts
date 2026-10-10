import { describe, expect, it } from 'vitest'
import { renderMarkdown } from './markdown.ts'

describe('renderMarkdown', () => {
  it('renders a paragraph', () => {
    expect(renderMarkdown('Hello **there**').trim()).toBe('<p>Hello <strong>there</strong></p>')
  })

  it('renders a list', () => {
    expect(renderMarkdown('- one\n- two').trim()).toBe('<ul>\n<li>one</li>\n<li>two</li>\n</ul>')
  })
})
