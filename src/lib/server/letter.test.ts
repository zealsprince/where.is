import type { Letter } from './letter.ts'
import { describe, expect, it } from 'vitest'
import { letterHtml, letterText } from './letter.ts'

const digest: Letter = {
  locale: 'en',
  intro: 'Here\'s what\'s new:',
  sections: [
    {
      title: 'Portugal',
      lines: [
        { text: 'New journal entry: Porto at night' },
        { text: 'Checked in at Lisbon', detail: 'Pastéis in Belém\nand a tram' },
      ],
      link: { label: 'Have a look', url: 'https://where.example/trips/portugal' },
    },
  ],
  footer: [
    { label: 'Change what you follow', url: 'https://where.example/me' },
  ],
}

describe('letterText', () => {
  it('lays a digest out as plain text', () => {
    expect(letterText(digest)).toBe([
      'Hey,',
      'Here\'s what\'s new:',
      'Portugal\n- New journal entry: Porto at night\n- Checked in at Lisbon\n  Pastéis in Belém\n  and a tram\nhttps://where.example/trips/portugal',
      'Change what you follow: https://where.example/me',
      'Andy\n',
    ].join('\n\n'))
  })

  it('puts a sign-in link on its own line and greets by name', () => {
    expect(letterText({
      locale: 'de',
      name: 'Sam',
      intro: 'hier ist dein Link zum Anmelden:',
      action: { label: 'Anmelden', url: 'https://where.example/login/verify?token=abc' },
      note: 'Er funktioniert einmal.',
    })).toBe('Hey Sam,\n\nhier ist dein Link zum Anmelden:\n\nhttps://where.example/login/verify?token=abc\n\nEr funktioniert einmal.\n\nAndy\n')
  })
})

describe('a quote', () => {
  const notice: Letter = {
    locale: 'en',
    intro: 'sam@example.com would like access.',
    quote: 'It\'s Sam <from work>\nLet me in?',
    action: { label: 'Answer them', url: 'https://where.example/admin/requests' },
    signature: 'where.is',
  }

  it('sets someone else\'s words apart, line by line', () => {
    expect(letterText(notice)).toBe('Hey,\n\nsam@example.com would like access.\n\n> It\'s Sam <from work>\n> Let me in?\n\nhttps://where.example/admin/requests\n\nwhere.is\n')
  })

  it('escapes them on the way into the markup', () => {
    const html = letterHtml(notice)

    expect(html).toContain('<blockquote')
    expect(html).toContain('It\'s Sam &lt;from work&gt;<br>Let me in?')
    expect(html).not.toContain('<from work>')
  })

  it('leaves no trace when there is none', () => {
    expect(letterHtml({ ...notice, quote: null })).not.toContain('<blockquote')
    expect(letterText({ ...notice, quote: null })).not.toContain('>')
  })
})

describe('letterHtml', () => {
  it('carries the same content as the text', () => {
    const html = letterHtml(digest)

    expect(html).toContain('<html lang="en">')
    expect(html).toContain('Porto at night')
    expect(html).toContain('Pastéis in Belém<br>and a tram')
    expect(html).toContain('href="https://where.example/trips/portugal"')
    expect(html).toContain('>Change what you follow</a>')
  })

  it('escapes what I and my guests typed', () => {
    const html = letterHtml({
      locale: 'en',
      name: '<b>Sam</b>',
      intro: 'Fish & chips',
      sections: [
        {
          title: 'A "quoted" <trip>',
          lines: [
            { text: '<script>alert(1)</script>', detail: '<img src=x>' },
          ],
          link: { label: 'Look', url: 'https://where.example/?a=1&b="2"' },
        },
      ],
    })

    expect(html).not.toContain('<script>')
    expect(html).not.toContain('<b>Sam</b>')
    expect(html).not.toContain('<img')
    expect(html).toContain('Hey &lt;b&gt;Sam&lt;/b&gt;,')
    expect(html).toContain('Fish &amp; chips')
    expect(html).toContain('href="https://where.example/?a=1&amp;b=&quot;2&quot;"')
  })
})
