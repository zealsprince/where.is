import { describe, expect, it } from 'vitest'
import { renderMarkdown } from './markdown.ts'

describe('renderMarkdown', () => {
  it('renders a paragraph', () => {
    expect(renderMarkdown('Hello **there**').trim()).toBe('<p>Hello <strong>there</strong></p>')
  })

  it('renders a list', () => {
    expect(renderMarkdown('- one\n- two').trim()).toBe('<ul>\n<li>one</li>\n<li>two</li>\n</ul>')
  })

  it('leaves my own HTML as it is', () => {
    expect(renderMarkdown('<b>mine</b>').trim()).toBe('<p><b>mine</b></p>')
  })

  it('turns someone else\'s HTML into text and drops links that would run script', () => {
    const html = renderMarkdown([
      '<script>alert(1)</script>',
      '',
      'Hi <img src=x onerror=alert(1)> there',
      '',
      '[click](javascript:alert(1)) [tab](java\tscript:alert(1)) [ok](https://example.com) [here](/trips/x)',
      '',
      '![pic](javascript:alert(1)) ![fine](https://example.com/a.jpg)',
    ].join('\n'), { trusted: false })

    expect(html).not.toMatch(/<script|<img src=x|href="java|src="java/i)
    expect(html).toContain('&lt;script&gt;')
    expect(html).toContain('<a href="https://example.com">ok</a>')
    expect(html).toContain('<a href="/trips/x">here</a>')
    expect(html).toContain('<img src="https://example.com/a.jpg" alt="fine">')
    expect(html).toContain('click')
  })
})
